import * as reservations from '../services/reservation.service.js';

const actorOf = (req) => ({ id: req.auth.userId, role: req.auth.role });

export async function create(req, res) {
  const data = await reservations.createReservation({ ...req.validated.body, userId: req.auth.userId });
  res.status(201).json({ data });
}

export async function mine(req, res) {
  res.json(await reservations.listMine(req.auth.userId));
}

export async function listAll(req, res) {
  res.json(await reservations.listAll(req.validated.query));
}

export async function cancel(req, res) {
  res.json({ data: await reservations.cancelReservation(req.validated.params.id, actorOf(req)) });
}

export async function pickup(req, res) {
  res.json({ data: await reservations.markPickedUp(req.validated.params.id, actorOf(req)) });
}

export async function returned(req, res) {
  res.json({ data: await reservations.markReturned(req.validated.params.id, actorOf(req)) });
}

export async function availability(req, res) {
  res.json({ data: await reservations.getAvailability(req.validated.params.id, req.validated.query) });
}
