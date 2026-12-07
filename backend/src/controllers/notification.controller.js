import * as notifications from '../services/notification.service.js';

export async function list(req, res) {
  const { items, unread } = await notifications.listForUser(req.auth.userId);
  res.json({ data: items, meta: { unread } });
}

export async function read(req, res) {
  res.json({ data: await notifications.markRead(req.auth.userId, req.validated.params.id) });
}

export async function readAll(req, res) {
  res.json({ data: { updated: await notifications.markAllRead(req.auth.userId) } });
}
