// In-app notifications: create, list and mark read.
import { Notification } from '../models/index.js';
import { AppError } from '../utils/AppError.js';

// `transaction` lets callers (event handlers) write the notification atomically with their change.
export function notify({ userId, type, title, message, reservationId = null }, { transaction } = {}) {
  return Notification.create({ userId, type, title, message, reservationId }, { transaction });
}

export async function listForUser(userId, { limit = 50 } = {}) {
  const [items, unread] = await Promise.all([
    Notification.findAll({ where: { userId }, order: [['createdAt', 'DESC'], ['id', 'DESC']], limit }),
    Notification.count({ where: { userId, readAt: null } }),
  ]);
  return { items, unread };
}

// Only the owner can mark a notification read. Someone else's id looks like "not found" (to ensure no information leak).
export async function markRead(userId, id) {
  const note = await Notification.findOne({ where: { id, userId } });
  if (!note) throw AppError.notFound('Notification not found');
  if (!note.readAt) await note.update({ readAt: new Date() });
  return note;
}

export async function markAllRead(userId) {
  const [count] = await Notification.update({ readAt: new Date() }, { where: { userId, readAt: null } });
  return count;
}