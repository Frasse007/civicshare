/**
 * Pure business rules for booking dates. No database, no HTTP: given dates in, a list of
 * problems out. Keeping rules pure means each one has a fast unit test and the same function
 * validates in the service and could be shared with the UI.
 */
import { addDays, daysBetween, isValidISODate, maxDate } from '../utils/dates.js';
import { RESERVATION_STATUS } from './reservationState.js';

export const RULES = Object.freeze({
  MAX_DAYS: 14, // longest single loan, inclusive of both dates
  MAX_ADVANCE_DAYS: 180, // how far ahead a booking may start
  MAX_OPEN_PER_USER: 5, // pending + active reservations one member may hold (fair sharing)
});

// Statuses that occupy the calendar. Returned and cancelled reservations free their dates.
export const BLOCKING_STATUSES = Object.freeze([RESERVATION_STATUS.PENDING, RESERVATION_STATUS.ACTIVE]);

// Returns [{ field, message }]; empty means valid. `today` is "YYYY-MM-DD" in the community time zone.
export function validateBookingRange({ startDate, endDate }, today) {
  const problems = [];
  if (!isValidISODate(startDate)) problems.push({ field: 'startDate', message: 'Start date must be a real date (YYYY-MM-DD)' });
  if (!isValidISODate(endDate)) problems.push({ field: 'endDate', message: 'End date must be a real date (YYYY-MM-DD)' });
  if (problems.length) return problems;

  if (startDate < today) problems.push({ field: 'startDate', message: 'Start date cannot be in the past' });
  if (endDate < startDate) problems.push({ field: 'endDate', message: 'End date must be on or after the start date' });
  if (startDate > addDays(today, RULES.MAX_ADVANCE_DAYS)) {
    problems.push({ field: 'startDate', message: `Reservations can start at most ${RULES.MAX_ADVANCE_DAYS} days ahead` });
  }
  if (endDate >= startDate && daysBetween(startDate, endDate) + 1 > RULES.MAX_DAYS) {
    problems.push({ field: 'endDate', message: `A loan can last at most ${RULES.MAX_DAYS} days` });
  }
  return problems;
}

/**
 * Last day a reservation occupies the tool. An active loan that is overdue still has the tool
 * out, so it keeps blocking the calendar through today instead of silently freeing the dates.
 */
export function effectiveEnd({ status, endDate }, today) {
  return status === RESERVATION_STATUS.ACTIVE ? maxDate(endDate, today) : endDate;
}
