/**
 * Calendar-date helpers (no time component).
 * Reservations are whole days, so working with ISO "YYYY-MM-DD" strings. They sort and compare
 * correctly as plain strings, which keeps the overlap logic trivial and free of timezone bugs.
 * All arithmetic is done in UTC so daylight-saving changes can never shift a date.
 */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

const toUtcMs = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

// True for a real calendar date such as "2026-02-28" (rejects "2026-02-30" and "2026-2-3").
export function isValidISODate(value) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const ms = toUtcMs(value);
  return new Date(ms).toISOString().slice(0, 10) === value;
}

// Today's date in a given IANA time zone, e.g. "America/Chicago".
export function todayIn(timeZone, now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function addDays(iso, days) {
  return new Date(toUtcMs(iso) + days * DAY_MS).toISOString().slice(0, 10);
}

// Whole days from a to b (negative if b is before a).
export function daysBetween(a, b) {
  return Math.round((toUtcMs(b) - toUtcMs(a)) / DAY_MS);
}

// Inclusive ranges overlap when each starts on or before the other ends.
export function rangesOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart <= bEnd && bStart <= aEnd;
}

// Every date from start to end inclusive.
export function eachDate(start, end) {
  const out = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

export const maxDate = (a, b) => (a > b ? a : b);
