// Catalog business logic: multi-parameter search, lookup and admin mutations.
import { Op } from 'sequelize';
import { sequelize, Tool, CATEGORIES, CONDITIONS, STATUSES } from '../models/index.js';
import { AppError } from '../utils/AppError.js';
import { eventBus, EVENTS } from '../events/eventBus.js';

const SORTS = {
  name: [['name', 'ASC']],
  safety: [['safetyRating', 'DESC'], ['name', 'ASC']],
  newest: [['createdAt', 'DESC']],
};

// Escapes LIKE wildcards so a user typing "50%" searches for the literal text.
export function escapeLike(term) {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`);
}

// Builds the Sequelize WHERE clause from validated filters.
export function buildToolWhere({ search, category, condition, status, minSafety } = {}) {
  const where = {};
  if (category) where.category = category;
  if (condition) where.condition = condition;
  if (status) where.status = status;
  if (minSafety) where.safetyRating = { [Op.gte]: minSafety };
  if (search) {
    const pattern = `%${escapeLike(search)}%`;
    where[Op.or] = [{ name: { [Op.iLike]: pattern } }, { description: { [Op.iLike]: pattern } }];
  }
  return where;
}

export async function listTools(query) {
  const { sort, page, pageSize } = query;
  const { rows, count } = await Tool.findAndCountAll({
    where: buildToolWhere(query),
    order: SORTS[sort],
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
  return {
    data: rows,
    meta: { total: count, page, pageSize, totalPages: Math.max(1, Math.ceil(count / pageSize)) },
    filters: { categories: CATEGORIES, conditions: CONDITIONS, statuses: STATUSES },
  };
}

export async function getTool(id) {
  const tool = await Tool.findByPk(id);
  if (!tool) throw AppError.notFound('Tool not found');
  return tool;
}

export function createTool(attrs) {
  return Tool.create(attrs);
}

/**
 * Admin-only (enforced in the route). Changes a tool's status inside one transaction and publishes
 * TOOL_STATUS_CHANGED. Subscribers react in the same transaction (e.g. moving a tool to maintenance
 * cancels its future pending reservations and notifies each borrower). If any reaction fails, the
 * status change rolls back with it, so a tool is never half-moved.
 */
export async function updateToolStatus(id, status, { now = new Date(), bus = eventBus } = {}) {
  return sequelize.transaction(async (transaction) => {
    const tool = await Tool.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!tool) throw AppError.notFound('Tool not found');
    const from = tool.status;
    const outcome = { cancelledReservations: 0 };
    if (from !== status) {
      tool.status = status;
      await tool.save({ transaction });
      await bus.emit(EVENTS.TOOL_STATUS_CHANGED, { tool, from, to: status, now, transaction, outcome });
    }
    return { tool, cancelledReservations: outcome.cancelledReservations };
  });
}
