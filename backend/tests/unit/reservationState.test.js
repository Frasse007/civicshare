import { describe, it, expect } from 'vitest';
import { nextStatus, canTransition, phaseOf, ACTION, RESERVATION_STATUS as S, RESERVATION_STATUSES } from '../../src/domain/reservationState.js';

describe('reservation state machine', () => {
  it.each([
    [S.PENDING, ACTION.PICKUP, S.ACTIVE],
    [S.PENDING, ACTION.CANCEL, S.CANCELLED],
    [S.ACTIVE, ACTION.RETURN, S.RETURNED],
  ])('%s + %s -> %s', (from, action, to) => {
    expect(canTransition(from, action)).toBe(true);
    expect(nextStatus(from, action)).toBe(to);
  });

  it('terminal states accept no actions', () => {
    for (const status of [S.RETURNED, S.CANCELLED]) {
      for (const action of Object.values(ACTION)) expect(canTransition(status, action)).toBe(false);
    }
  });

  it('exhaustively rejects every other (status, action) pair with a 409', () => {
    const legal = new Set(['pending:pickup', 'pending:cancel', 'active:return']);
    for (const status of RESERVATION_STATUSES) {
      for (const action of Object.values(ACTION)) {
        if (legal.has(`${status}:${action}`)) continue;
        expect(() => nextStatus(status, action), `${status}+${action}`).toThrowError(/Cannot/);
        try { nextStatus(status, action); } catch (e) { expect(e.status).toBe(409); }
      }
    }
  });

  it('cannot cancel an active loan (the tool is already out) or return an unpicked one', () => {
    expect(() => nextStatus(S.ACTIVE, ACTION.CANCEL)).toThrow(/active/);
    expect(() => nextStatus(S.PENDING, ACTION.RETURN)).toThrow(/pending/);
  });

  it('tolerates unknown statuses without crashing', () => {
    expect(canTransition('weird', ACTION.CANCEL)).toBe(false);
  });
});

describe('phaseOf (dashboard bucket)', () => {
  const today = '2026-12-06';
  const phase = (status, startDate, endDate) => phaseOf({ status, startDate, endDate }, today);

  it('pending in the future is upcoming', () => expect(phase(S.PENDING, '2026-12-10', '2026-12-12')).toBe('upcoming'));
  it('pending whose window has started is still upcoming (pickup due)', () => expect(phase(S.PENDING, '2026-12-05', '2026-12-08')).toBe('upcoming'));
  it('pending whose window ended is past (never collected)', () => expect(phase(S.PENDING, '2026-12-01', '2026-12-03')).toBe('past'));
  it('active and due today is active, not overdue', () => expect(phase(S.ACTIVE, '2026-12-01', '2026-12-06')).toBe('active'));
  it('active the day after the due date is overdue', () => expect(phase(S.ACTIVE, '2026-11-28', '2026-12-05')).toBe('overdue'));
  it('returned and cancelled are past whatever the dates', () => {
    expect(phase(S.RETURNED, '2026-12-10', '2026-12-12')).toBe('past');
    expect(phase(S.CANCELLED, '2026-12-10', '2026-12-12')).toBe('past');
  });
});
