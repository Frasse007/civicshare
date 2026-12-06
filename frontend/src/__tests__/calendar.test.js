import { describe, it, expect } from 'vitest';
import {
  addDays, daysBetween, inclusiveLength, eachDate, addMonths, compareMonths, monthMatrix, monthOf, monthLabel,
  buildBlockedSet, disabledReason, nextSelection, isInRange, describeRange, formatLong,
} from '../utils/calendar.js';

const ctx = (over = {}) => ({ today: '2026-12-06', maxAdvanceDays: 180, blocked: new Set(), maintenance: false, ...over });

describe('date arithmetic', () => {
  it('adds days across month, year and leap-day boundaries', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
  });
  it('is immune to daylight-saving shifts', () => {
    expect(daysBetween('2026-03-07', '2026-03-09')).toBe(2); // US spring forward
    expect(daysBetween('2026-10-31', '2026-11-02')).toBe(2); // fall back
  });
  it('counts inclusive length and lists every date', () => {
    expect(inclusiveLength('2026-12-06', '2026-12-06')).toBe(1);
    expect(inclusiveLength('2026-12-06', '2026-12-08')).toBe(3);
    expect(eachDate('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  });
});

describe('month navigation', () => {
  it('wraps years in both directions', () => {
    expect(addMonths({ year: 2026, month: 11 }, 1)).toEqual({ year: 2027, month: 0 });
    expect(addMonths({ year: 2026, month: 0 }, -1)).toEqual({ year: 2025, month: 11 });
    expect(addMonths({ year: 2026, month: 5 }, -18)).toEqual({ year: 2024, month: 11 });
  });
  it('compares months and derives them from dates and labels', () => {
    expect(compareMonths({ year: 2027, month: 0 }, { year: 2026, month: 11 })).toBe(1);
    expect(monthOf('2026-12-06')).toEqual({ year: 2026, month: 11 });
    expect(monthLabel({ year: 2026, month: 11 })).toBe('December 2026');
  });
  it('builds a Sunday-first grid padded with nulls', () => {
    const weeks = monthMatrix({ year: 2026, month: 11 }); // Dec 1 2026 is a Tuesday
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks[0].slice(0, 3)).toEqual([null, null, '2026-12-01']);
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
    expect(weeks.at(-1).at(-1)).toBeNull();
  });
  it('handles February in leap and non-leap years', () => {
    expect(monthMatrix({ year: 2028, month: 1 }).flat().filter(Boolean)).toHaveLength(29);
    expect(monthMatrix({ year: 2027, month: 1 }).flat().filter(Boolean)).toHaveLength(28);
  });
});

describe('disabledReason', () => {
  it('flags past, too-far, booked and maintenance days (in that precedence after maintenance)', () => {
    const c = ctx({ blocked: buildBlockedSet([{ startDate: '2026-12-10', endDate: '2026-12-11' }]) });
    expect(disabledReason('2026-12-05', c)).toBe('past');
    expect(disabledReason('2026-12-06', c)).toBeNull(); // today is bookable
    expect(disabledReason('2026-12-10', c)).toBe('booked');
    expect(disabledReason('2026-12-12', c)).toBeNull();
    expect(disabledReason('2027-06-04', c)).toBeNull(); // exactly today + 180
    expect(disabledReason('2027-06-05', c)).toBe('too-far');
    expect(disabledReason('2026-12-20', ctx({ maintenance: true }))).toBe('maintenance');
  });
  it('expands blocked ranges', () => {
    expect([...buildBlockedSet([{ startDate: '2026-12-10', endDate: '2026-12-12' }, { startDate: '2026-12-20', endDate: '2026-12-20' }])])
      .toEqual(['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-20']);
    expect(buildBlockedSet().size).toBe(0);
  });
});

describe('nextSelection', () => {
  const none = { start: null, end: null };
  it('starts a range, then completes it', () => {
    const first = nextSelection(none, '2026-12-08', ctx(), 14);
    expect(first).toEqual({ start: '2026-12-08', end: null, notice: null });
    expect(nextSelection(first, '2026-12-10', ctx(), 14)).toEqual({ start: '2026-12-08', end: '2026-12-10', notice: null });
  });
  it('clicking the start day again makes a one-day loan', () => {
    expect(nextSelection({ start: '2026-12-08', end: null }, '2026-12-08', ctx(), 14).end).toBe('2026-12-08');
  });
  it('clicking before the start moves the start; clicking after a complete range starts over', () => {
    expect(nextSelection({ start: '2026-12-10', end: null }, '2026-12-08', ctx(), 14)).toMatchObject({ start: '2026-12-08', end: null });
    expect(nextSelection({ start: '2026-12-08', end: '2026-12-10' }, '2026-12-15', ctx(), 14)).toMatchObject({ start: '2026-12-15', end: null });
  });
  it('accepts exactly the maximum length and refuses one more with a notice', () => {
    expect(nextSelection({ start: '2026-12-08', end: null }, '2026-12-21', ctx(), 14).end).toBe('2026-12-21');
    const refused = nextSelection({ start: '2026-12-08', end: null }, '2026-12-22', ctx(), 14);
    expect(refused).toMatchObject({ start: '2026-12-22', end: null });
    expect(refused.notice).toMatch(/at most 14 days/);
  });
  it('refuses a range that crosses a reserved day', () => {
    const c = ctx({ blocked: new Set(['2026-12-10']) });
    const result = nextSelection({ start: '2026-12-08', end: null }, '2026-12-12', c, 14);
    expect(result).toMatchObject({ start: '2026-12-12', end: null });
    expect(result.notice).toMatch(/already reserved/);
  });
  it('ignores clicks on disabled days', () => {
    const before = { start: '2026-12-08', end: null };
    expect(nextSelection(before, '2026-12-01', ctx(), 14)).toEqual({ ...before, notice: null });
    expect(nextSelection(none, '2026-12-01', ctx(), 14)).toEqual({ start: null, end: null, notice: null });
  });
});

describe('labels', () => {
  it('checks range membership', () => {
    expect(isInRange('2026-12-09', '2026-12-08', '2026-12-10')).toBe(true);
    expect(isInRange('2026-12-11', '2026-12-08', '2026-12-10')).toBe(false);
    expect(isInRange('2026-12-09', '2026-12-08', null)).toBe(false);
  });
  it('describes every selection state', () => {
    expect(describeRange(null, null)).toMatch(/Select a pickup day/);
    expect(describeRange('2026-12-08', null)).toMatch(/select a return day/);
    expect(describeRange('2026-12-08', '2026-12-08')).toMatch(/\(1 day\)/);
    expect(describeRange('2026-12-08', '2026-12-10')).toBe(`${formatLong('2026-12-08')} to ${formatLong('2026-12-10')} (3 days)`);
  });
});
