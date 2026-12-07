import { describe, it, expect } from 'vitest';
import { validateBookingRange, effectiveEnd, RULES, BLOCKING_STATUSES } from '../../src/domain/reservationRules.js';
import { addDays } from '../../src/utils/dates.js';

const today = '2026-12-06';
const fields = (problems) => problems.map((p) => p.field);

describe('validateBookingRange', () => {
  it('accepts a normal booking', () => {
    expect(validateBookingRange({ startDate: '2026-12-10', endDate: '2026-12-12' }, today)).toEqual([]);
  });
  it('accepts a single-day booking starting today', () => {
    expect(validateBookingRange({ startDate: today, endDate: today }, today)).toEqual([]);
  });
  it('rejects malformed or impossible dates before any other rule', () => {
    expect(fields(validateBookingRange({ startDate: '12/10/2026', endDate: '2026-12-12' }, today))).toEqual(['startDate']);
    expect(fields(validateBookingRange({ startDate: '2026-02-30', endDate: 'nope' }, today))).toEqual(['startDate', 'endDate']);
    expect(fields(validateBookingRange({}, today))).toEqual(['startDate', 'endDate']);
  });
  it('rejects a start date in the past', () => {
    const [p] = validateBookingRange({ startDate: '2026-12-05', endDate: '2026-12-07' }, today);
    expect(p).toEqual({ field: 'startDate', message: 'Start date cannot be in the past' });
  });
  it('rejects an end date before the start date', () => {
    expect(validateBookingRange({ startDate: '2026-12-12', endDate: '2026-12-10' }, today)[0].field).toBe('endDate');
  });
  it('enforces the maximum loan length exactly at the boundary', () => {
    const start = '2026-12-10';
    expect(validateBookingRange({ startDate: start, endDate: addDays(start, RULES.MAX_DAYS - 1) }, today)).toEqual([]);
    const tooLong = validateBookingRange({ startDate: start, endDate: addDays(start, RULES.MAX_DAYS) }, today);
    expect(tooLong[0].message).toMatch(/at most 14 days/);
  });
  it('enforces the booking horizon exactly at the boundary', () => {
    const last = addDays(today, RULES.MAX_ADVANCE_DAYS);
    expect(validateBookingRange({ startDate: last, endDate: last }, today)).toEqual([]);
    const next = addDays(last, 1);
    expect(validateBookingRange({ startDate: next, endDate: next }, today)[0].message).toMatch(/180 days ahead/);
  });
  it('reports several problems at once so a form can show them together', () => {
    const problems = validateBookingRange({ startDate: '2026-12-01', endDate: '2026-11-20' }, today);
    expect(fields(problems)).toEqual(['startDate', 'endDate']);
  });
});

describe('effectiveEnd', () => {
  it('uses the end date for pending reservations', () => {
    expect(effectiveEnd({ status: 'pending', endDate: '2026-12-10' }, today)).toBe('2026-12-10');
  });
  it('keeps an overdue active loan blocking the calendar through today', () => {
    expect(effectiveEnd({ status: 'active', endDate: '2026-12-01' }, today)).toBe(today);
  });
  it('does not shorten an active loan that is not yet due', () => {
    expect(effectiveEnd({ status: 'active', endDate: '2026-12-09' }, today)).toBe('2026-12-09');
  });
});

describe('BLOCKING_STATUSES', () => {
  it('only pending and active reservations occupy dates', () => {
    expect([...BLOCKING_STATUSES].sort()).toEqual(['active', 'pending']);
  });
});
