import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { validate } from '../middleware/validate.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { ROLES } from '../models/index.js';
import { createReservationSchema, reservationIdParams, listReservationsQuery } from '../validators/reservation.validators.js';
import * as ctrl from '../controllers/reservation.controller.js';

export function createReservationRouter({ rateLimitMax = 120 } = {}) {
  const router = Router();
  // Writes are the expensive, abusable calls (each takes a row lock), so they get their own limiter.
  const writeLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: rateLimitMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many requests. Please slow down.' } },
  });
  const adminOnly = [authenticate, requireRole(ROLES.ADMIN)];

  router.get('/mine', authenticate, ctrl.mine);
  router.get('/', ...adminOnly, validate(listReservationsQuery, 'query'), ctrl.listAll);
  router.post('/', authenticate, writeLimiter, validate(createReservationSchema), ctrl.create);
  router.patch('/:id/cancel', authenticate, writeLimiter, validate(reservationIdParams, 'params'), ctrl.cancel);
  router.post('/:id/pickup', ...adminOnly, writeLimiter, validate(reservationIdParams, 'params'), ctrl.pickup);
  router.post('/:id/return', ...adminOnly, writeLimiter, validate(reservationIdParams, 'params'), ctrl.returned);
  return router;
}
