import { Op } from 'sequelize';
import { sequelize, Reservation, Tool, User } from '../models/index.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { addDays, daysBetween, rangesOverlap, todayIn, maxDate } from '../utils/dates.js';
import { RULES, BLOCKING_STATUSES, validateBookingRange, effectiveEnd } from '../domain/reservationRules.js';
import { ACTION, RESERVATION_STATUS, nextStatus, phaseOf } from '../domain/reservationState.js';
import { eventBus, EVENTS } from '../events/eventBus.js';

const today = (now) => todayIn(env.APP_TIMEZONE, now);

// "Tue, Dec 8" - readable in the instructions members see on their dashboard.
const friendly = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

const TOOL_ATTRS = ['id', 'name', 'emoji', 'category', 'pickupStation', 'status'];

// Shapes a reservation for the API, adding the derived fields the dashboard needs.
export function presentReservation(reservation, todayStr) {
  const r = typeof reservation.toJSON === 'function' ? reservation.toJSON() : reservation;
  const phase = phaseOf(r, todayStr);
  const out = {
    id: r.id,
    toolId: r.toolId,
    userId: r.userId,
    startDate: r.startDate,
    endDate: r.endDate,
    status: r.status,
    note: r.note,
    cancelReason: r.cancelReason,
    phase,
    daysUntilStart: daysBetween(todayStr, r.startDate),
    daysUntilDue: daysBetween(todayStr, r.endDate),
    createdAt: r.createdAt,
    tool: r.tool,
    user: r.user,
  };
  if (phase === 'overdue') {
    out.daysOverdue = daysBetween(r.endDate, todayStr);
    out.returnInstructions = `Overdue by ${out.daysOverdue} day${out.daysOverdue === 1 ? '' : 's'}. Please return the tool to ${r.tool?.pickupStation ?? 'its pickup station'} as soon as you can and let an inventory manager know so it can be checked back in.`;
  } else if (phase === 'active') {
    out.returnInstructions = `Return by ${friendly(r.endDate)} to ${r.tool?.pickupStation ?? 'its pickup station'}, cleaned and with all accessories.`;
  }
  return out;
}

// Reservations that would collide with [startDate, endDate] on a tool (caller holds the tool lock).
async function findConflicts(toolId, startDate, endDate, todayStr, transaction) {
  const candidates = await Reservation.findAll({
    where: { toolId, status: { [Op.in]: BLOCKING_STATUSES }, startDate: { [Op.lte]: endDate } },
    transaction,
  });
  return candidates.filter((r) => rangesOverlap(startDate, endDate, r.startDate, effectiveEnd(r, todayStr)));
}

export async function createReservation({ userId, toolId, startDate, endDate, note }, { now = new Date(), bus = eventBus } = {}) {
  const todayStr = today(now);
  const problems = validateBookingRange({ startDate, endDate }, todayStr);
  if (problems.length) throw AppError.validation(problems);

  return sequelize.transaction(async (transaction) => {
    // Serialises all bookings for this tool.
    const tool = await Tool.findByPk(toolId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!tool) throw AppError.notFound('Tool not found');
    if (tool.status === 'maintenance') {
      throw AppError.conflict('This tool is under maintenance and cannot be reserved right now');
    }

    const open = await Reservation.count({ where: { userId, status: { [Op.in]: BLOCKING_STATUSES } }, transaction });
    if (open >= RULES.MAX_OPEN_PER_USER) {
      throw AppError.conflict(`You already have ${RULES.MAX_OPEN_PER_USER} open reservations. Return or cancel one first.`);
    }

    const [clash] = await findConflicts(toolId, startDate, endDate, todayStr, transaction);
    if (clash) {
      throw AppError.conflict('Those dates are no longer available for this tool', [
        { field: 'startDate', message: `Already reserved ${clash.startDate} to ${effectiveEnd(clash, todayStr)}` },
      ]);
    }

    const reservation = await Reservation.create({ userId, toolId, startDate, endDate, note: note || null }, { transaction });
    await bus.emit(EVENTS.RESERVATION_CREATED, { reservation, tool, transaction });
    reservation.setDataValue('tool', tool);
    return presentReservation(reservation, todayStr);
  });
}

// Everything the signed-in member has booked, newest first, bucketed for the dashboard.
export async function listMine(userId, { now = new Date() } = {}) {
  const todayStr = today(now);
  const rows = await Reservation.findAll({
    where: { userId },
    include: [{ model: Tool, as: 'tool', attributes: TOOL_ATTRS }],
    order: [['startDate', 'DESC'], ['id', 'DESC']],
  });
  const data = rows.map((r) => presentReservation(r, todayStr));
  const summary = { overdue: 0, active: 0, upcoming: 0, past: 0 };
  data.forEach((r) => { summary[r.phase] += 1; });
  return { data, summary, today: todayStr };
}

// Admin view of every reservation, filterable and paged.
export async function listAll({ status, toolId, page, pageSize }, { now = new Date() } = {}) {
  const todayStr = today(now);
  const where = {};
  if (status) where.status = status;
  if (toolId) where.toolId = toolId;
  const { rows, count } = await Reservation.findAndCountAll({
    where,
    include: [
      { model: Tool, as: 'tool', attributes: TOOL_ATTRS },
      { model: User, as: 'user', attributes: ['id', 'name', 'email'] },
    ],
    order: [['startDate', 'ASC'], ['id', 'ASC']],
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
  return {
    data: rows.map((r) => presentReservation(r, todayStr)),
    meta: { total: count, page, pageSize, totalPages: Math.max(1, Math.ceil(count / pageSize)) },
  };
}

async function loadForActor(id, actor, transaction) {
  const reservation = await Reservation.findByPk(id, {
    include: [{ model: Tool, as: 'tool', attributes: TOOL_ATTRS }],
    transaction,
  });
  // Someone else's reservation looks exactly like a missing one (no information leak).
  if (!reservation || (actor.role !== 'admin' && reservation.userId !== actor.id)) {
    throw AppError.notFound('Reservation not found');
  }
  return reservation;
}

export async function cancelReservation(id, actor, { now = new Date() } = {}) {
  const todayStr = today(now);
  return sequelize.transaction(async (transaction) => {
    const reservation = await loadForActor(id, actor, transaction);
    const status = nextStatus(reservation.status, ACTION.CANCEL);
    await reservation.update(
      { status, cancelReason: actor.role === 'admin' && reservation.userId !== actor.id ? 'admin' : 'member', cancelledAt: new Date() },
      { transaction },
    );
    return presentReservation(reservation, todayStr);
  });
}

// Admin checks a tool out to the borrower. Allowed only inside the reserved window.
export async function markPickedUp(id, actor, { now = new Date(), bus = eventBus } = {}) {
  const todayStr = today(now);
  return sequelize.transaction(async (transaction) => {
    const reservation = await loadForActor(id, actor, transaction);
    const tool = await Tool.findByPk(reservation.toolId, { transaction, lock: transaction.LOCK.UPDATE });
    const status = nextStatus(reservation.status, ACTION.PICKUP);
    if (tool.status === 'maintenance') throw AppError.conflict('This tool is under maintenance and cannot be picked up');
    if (todayStr < reservation.startDate) throw AppError.conflict(`Pickup opens on ${reservation.startDate}`);
    if (todayStr > reservation.endDate) throw AppError.conflict('This reservation has already ended');
    await reservation.update({ status, pickedUpAt: new Date() }, { transaction });
    await bus.emit(EVENTS.RESERVATION_PICKED_UP, { reservation, tool, transaction });
    return presentReservation(reservation, todayStr);
  });
}

export async function markReturned(id, actor, { now = new Date(), bus = eventBus } = {}) {
  const todayStr = today(now);
  return sequelize.transaction(async (transaction) => {
    const reservation = await loadForActor(id, actor, transaction);
    const tool = await Tool.findByPk(reservation.toolId, { transaction, lock: transaction.LOCK.UPDATE });
    const status = nextStatus(reservation.status, ACTION.RETURN);
    await reservation.update({ status, returnedAt: new Date() }, { transaction });
    await bus.emit(EVENTS.RESERVATION_RETURNED, { reservation, tool, transaction });
    return presentReservation(reservation, todayStr);
  });
}

/**
 * Calendar data for the booking UI: which days are taken, without revealing who took them.
 * A tool under maintenance reports `maintenance: true` and the UI disables every date.
 */
export async function getAvailability(toolId, { from, to } = {}, { now = new Date() } = {}) {
  const todayStr = today(now);
  const start = from ?? todayStr;
  const end = to ?? addDays(start, 90);
  if (end < start) throw AppError.validation([{ field: 'to', message: '"to" must be on or after "from"' }]);
  if (daysBetween(start, end) > 366) throw AppError.validation([{ field: 'to', message: 'Range cannot exceed one year' }]);

  const tool = await Tool.findByPk(toolId);
  if (!tool) throw AppError.notFound('Tool not found');

  const rows = await Reservation.findAll({
    where: { toolId, status: { [Op.in]: BLOCKING_STATUSES }, startDate: { [Op.lte]: end } },
    order: [['startDate', 'ASC']],
  });
  const blockedRanges = rows
    .map((r) => ({ startDate: r.startDate, endDate: effectiveEnd(r, todayStr) }))
    .filter((r) => r.endDate >= start)
    .map((r) => ({ startDate: maxDate(r.startDate, start), endDate: r.endDate > end ? end : r.endDate }));

  return {
    toolId: tool.id,
    toolStatus: tool.status,
    maintenance: tool.status === 'maintenance',
    today: todayStr,
    from: start,
    to: end,
    rules: { maxDays: RULES.MAX_DAYS, maxAdvanceDays: RULES.MAX_ADVANCE_DAYS },
    blockedRanges,
  };
}

/**
 * Cancels every pending reservation that has not ended yet for a tool (used when it goes under
 * maintenance). Returns the affected reservations so the caller can notify each borrower.
 * Active loans are left alone: the tool is physically with the borrower.
 */
export async function cancelPendingForTool(toolId, { reason, transaction, now = new Date() }) {
  const todayStr = today(now);
  const pending = await Reservation.findAll({
    where: { toolId, status: RESERVATION_STATUS.PENDING, endDate: { [Op.gte]: todayStr } },
    transaction,
  });
  for (const reservation of pending) {
    await reservation.update(
      { status: nextStatus(reservation.status, ACTION.CANCEL), cancelReason: reason, cancelledAt: new Date() },
      { transaction },
    );
  }
  return pending;
}
