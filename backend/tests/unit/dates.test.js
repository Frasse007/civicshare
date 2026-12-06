import { describe, it, expect } from 'vitest';
import { isValidISODate, todayIn, addDays, daysBetween, rangesOverlap, eachDate, maxDate } from '../../src/utils/dates.js';

describe('isValidISODate', () => {
  it.each(['2026-01-01', '2026-12-31', '2028-02-29'])('accepts %s', (d) => expect(isValidISODate(d)).toBe(true));
  it.each(['2026-02-30', '2027-02-29', '2026-13-01', '2026-1-5', '26-01-01', '', null, undefined, 20260101, '2026-01-01T00:00:00Z'])(
    'rejects %j',
    (d) => expect(isValidISODate(d)).toBe(false),
  );
});

describe('todayIn', () => {
  it('uses the community time zone, not UTC', () => {
    // 02:30 UTC on Dec 7 is still the evening of Dec 6 in Chicago (UTC-6).
    const now = new Date('2026-12-07T02:30:00Z');
    expect(todayIn('America/Chicago', now)).toBe('2026-12-06');
    expect(todayIn('UTC', now)).toBe('2026-12-07');
  });
  it('follows daylight saving changes', () => {
    expect(todayIn('America/Chicago', new Date('2026-07-01T04:30:00Z'))).toBe('2026-06-30'); // UTC-5
  });
});

describe('date arithmetic', () => {
  it('adds days across month, year and leap boundaries', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('is not affected by daylight saving transitions', () => {
    expect(addDays('2026-03-07', 1)).toBe('2026-03-08');
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09');
    expect(daysBetween('2026-03-01', '2026-03-31')).toBe(30);
  });
  it('computes signed day differences', () => {
    expect(daysBetween('2026-05-01', '2026-05-04')).toBe(3);
    expect(daysBetween('2026-05-04', '2026-05-01')).toBe(-3);
    expect(daysBetween('2026-05-01', '2026-05-01')).toBe(0);
  });
  it('lists dates inclusively', () => {
    expect(eachDate('2026-05-30', '2026-06-02')).toEqual(['2026-05-30', '2026-05-31', '2026-06-01', '2026-06-02']);
    expect(eachDate('2026-05-01', '2026-05-01')).toEqual(['2026-05-01']);
    expect(eachDate('2026-05-02', '2026-05-01')).toEqual([]);
  });
  it('picks the later date', () => expect(maxDate('2026-01-02', '2026-01-01')).toBe('2026-01-02'));
});

describe('rangesOverlap (inclusive)', () => {
  it.each([
    ['identical', '2026-05-10', '2026-05-12', '2026-05-10', '2026-05-12', true],
    ['partial overlap at the start', '2026-05-08', '2026-05-10', '2026-05-10', '2026-05-12', true],
    ['sharing only the last day', '2026-05-10', '2026-05-12', '2026-05-12', '2026-05-14', true],
    ['one inside the other', '2026-05-01', '2026-05-30', '2026-05-10', '2026-05-12', true],
    ['back to back (next day) does not overlap', '2026-05-10', '2026-05-12', '2026-05-13', '2026-05-14', false],
    ['entirely before', '2026-05-01', '2026-05-02', '2026-05-10', '2026-05-12', false],
    ['single day vs single day', '2026-05-10', '2026-05-10', '2026-05-10', '2026-05-10', true],
  ])('%s', (_label, a1, a2, b1, b2, expected) => {
    expect(rangesOverlap(a1, a2, b1, b2)).toBe(expected);
    expect(rangesOverlap(b1, b2, a1, a2)).toBe(expected); // symmetric
  });
});
