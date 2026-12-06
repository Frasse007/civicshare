import { z } from 'zod';
import { RESERVATION_STATUSES } from '../domain/reservationState.js';

const positiveInt = z.coerce.number().int().positive();

const dateString = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD');

export const createReservationSchema = z.object({
  toolId: positiveInt,
  startDate: dateString,
  endDate: dateString,
  note: z.string().trim().max(300, 'Note must be 300 characters or fewer').optional(),
});

export const reservationIdParams = z.object({ id: positiveInt });

export const availabilityQuery = z.object({
  from: dateString.optional(),
  to: dateString.optional(),
});

export const listReservationsQuery = z.object({
  status: z.enum(RESERVATION_STATUSES).optional(),
  toolId: positiveInt.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const notificationIdParams = reservationIdParams;
