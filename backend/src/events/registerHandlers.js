/**
 * Wires domain events to their reactions (the Observer subscribers).
 * Idempotent: calling it twice on the same bus does not double-register (createApp may run in tests many times).
 */
import { eventBus, EVENTS } from './eventBus.js';
import { notify } from '../services/notification.service.js';
import { cancelPendingForTool } from '../services/reservation.service.js';
import { Reservation } from '../models/index.js';

const wired = new WeakSet();

export function registerDomainHandlers(bus = eventBus) {
  if (wired.has(bus)) return bus;
  wired.add(bus);

  // A new booking confirms receipt to the member.
  bus.on(EVENTS.RESERVATION_CREATED, ({ reservation, tool, transaction }) =>
    notify(
      {
        userId: reservation.userId,
        type: 'reservation.created',
        title: 'Reservation requested',
        message: `${tool.name}: ${reservation.startDate} to ${reservation.endDate}. Pick it up at ${tool.pickupStation}.`,
        reservationId: reservation.id,
      },
      { transaction },
    ),
  );

  // A tool pulled for maintenance cancels future pending bookings and tells each borrower why.
  bus.on(EVENTS.TOOL_STATUS_CHANGED, async ({ tool, to, now, transaction, outcome }) => {
    if (to !== 'maintenance') return;
    const cancelled = await cancelPendingForTool(tool.id, { reason: 'tool_maintenance', transaction, now });
    for (const reservation of cancelled) {
      await notify(
        {
          userId: reservation.userId,
          type: 'reservation.cancelled',
          title: 'Reservation cancelled',
          message: `${tool.name} (${reservation.startDate} to ${reservation.endDate}) is now under maintenance, so your booking was cancelled. You can book again once it is back in service.`,
          reservationId: reservation.id,
        },
        { transaction },
      );
    }
    outcome.cancelledReservations = cancelled.length;
  });

  // Picking up a tool marks it "In use", returning it frees it again unless another loan is still out.
  bus.on(EVENTS.RESERVATION_PICKED_UP, async ({ tool, transaction }) => {
    if (tool.status !== 'borrowed') await tool.update({ status: 'borrowed' }, { transaction });
  });
  bus.on(EVENTS.RESERVATION_RETURNED, async ({ reservation, tool, transaction }) => {
    const stillOut = await Reservation.count({ where: { toolId: tool.id, status: 'active' }, transaction });
    if (!stillOut && tool.status === 'borrowed') await tool.update({ status: 'available' }, { transaction });
    await notify(
      { userId: reservation.userId, type: 'reservation.returned', title: 'Thanks for returning it', message: `${tool.name} was checked back in.`, reservationId: reservation.id },
      { transaction },
    );
  });

  return bus;
}
