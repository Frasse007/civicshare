/**
 * Reservation lifecycle as an explicit, table-driven state machine (State pattern).
 *
 *              pickup            return
 *   pending ───────────▶ active ───────────▶ returned
 *      │
 *      └──── cancel ───▶ cancelled
 *
 * Why a table instead of scattered `if (status === ...)` checks: every legal move lives in one
 * place, illegal moves fail the same way everywhere (409).
 */
import { AppError } from '../utils/AppError.js';

export const RESERVATION_STATUS = Object.freeze({
  PENDING: 'pending',
  ACTIVE: 'active',
  RETURNED: 'returned',
  CANCELLED: 'cancelled',
});
export const RESERVATION_STATUSES = Object.freeze(Object.values(RESERVATION_STATUS));

export const ACTION = Object.freeze({ PICKUP: 'pickup', RETURN: 'return', CANCEL: 'cancel' });

const TRANSITIONS = Object.freeze({
  [RESERVATION_STATUS.PENDING]: { [ACTION.PICKUP]: RESERVATION_STATUS.ACTIVE, [ACTION.CANCEL]: RESERVATION_STATUS.CANCELLED },
  [RESERVATION_STATUS.ACTIVE]: { [ACTION.RETURN]: RESERVATION_STATUS.RETURNED },
  [RESERVATION_STATUS.RETURNED]: {},
  [RESERVATION_STATUS.CANCELLED]: {},
});

export function canTransition(status, action) {
  return Boolean(TRANSITIONS[status]?.[action]);
}

// Returns the new status or throws 409 with a message the UI can show verbatim.
export function nextStatus(status, action) {
  const next = TRANSITIONS[status]?.[action];
  if (!next) throw AppError.conflict(`Cannot ${action} a reservation that is ${status}`);
  return next;
}

export function phaseOf({ status, endDate }, today) {
  if (status === RESERVATION_STATUS.RETURNED || status === RESERVATION_STATUS.CANCELLED) return 'past';
  if (status === RESERVATION_STATUS.ACTIVE) return endDate < today ? 'overdue' : 'active';
  return endDate < today ? 'past' : 'upcoming';
}
