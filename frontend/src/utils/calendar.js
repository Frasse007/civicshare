/**
 * Pure date-range calendar logic for the booking UI. No React, no Date-from-clock: "today" always comes
 * from the server (community time zone), so the calendar agrees with the API about what is in the past.
 * Dates are ISO strings (YYYY-MM-DD) and all arithmetic is done in UTC to avoid daylight-saving bugs.
 */
const DAY_MS = 86_400_000;

const toUtc = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const fromUtc = (ms) => new Date(ms).toISOString().slice(0, 10);

export const addDays = (iso, n) => fromUtc(toUtc(iso) + n * DAY_MS);
export const daysBetween = (a, b) => Math.round((toUtc(b) - toUtc(a)) / DAY_MS);
export const inclusiveLength = (start, end) => daysBetween(start, end) + 1;

export function eachDate(start, end) {
  const out = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

export const monthOf = (iso) => ({ year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)) - 1 });

export function addMonths({ year, month }, n) {
  const index = year * 12 + month + n;
  return { year: Math.floor(index / 12), month: ((index % 12) + 12) % 12 };
}

export const compareMonths = (a, b) => (a.year - b.year) * 12 + (a.month - b.month);

export function monthLabel({ year, month }) {
  return new Date(Date.UTC(year, month, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

// Weeks (Sunday first) of the month, cells are ISO dates or null padding.
export function monthMatrix({ year, month }) {
  const first = new Date(Date.UTC(year, month, 1));
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells = Array(first.getUTCDay()).fill(null);
  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push(`${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

// Expands the API's blockedRanges into a Set of ISO dates for O(1) lookups.
export function buildBlockedSet(ranges = []) {
  const set = new Set();
  ranges.forEach(({ startDate, endDate }) => eachDate(startDate, endDate).forEach((d) => set.add(d)));
  return set;
}

/**
 * Why a day cannot be picked, or null when it can.
 * ctx: { today, maxAdvanceDays, blocked:Set, maintenance:boolean }
 */
export function disabledReason(date, { today, maxAdvanceDays, blocked, maintenance }) {
  if (maintenance) return 'maintenance';
  if (date < today) return 'past';
  if (date > addDays(today, maxAdvanceDays)) return 'too-far';
  if (blocked.has(date)) return 'booked';
  return null;
}

export const REASON_LABEL = {
  maintenance: 'under maintenance',
  past: 'in the past',
  'too-far': 'too far ahead to book',
  booked: 'already reserved',
};

/**
 * Click handling for a range picker. Returns { start, end, notice }.
 *  - first click (or a click after a complete range) starts a new range
 *  - clicking earlier than the start moves the start
 *  - clicking the start day again books that single day
 *  - a range that is too long or crosses a reserved day is refused with a notice and restarts at the click.
 */
export function nextSelection({ start, end }, clicked, ctx, maxDays) {
  const restart = (notice = null) => ({ start: clicked, end: null, notice });
  if (disabledReason(clicked, ctx)) return { start, end, notice: null };
  if (!start || end) return restart();
  if (clicked < start) return restart();

  if (inclusiveLength(start, clicked) > maxDays) {
    return restart(`You can borrow a tool for at most ${maxDays} days. Starting a new range from ${clicked}.`);
  }
  const crossesBooked = eachDate(start, clicked).some((d) => ctx.blocked.has(d));
  if (crossesBooked) {
    return restart('That range includes days that are already reserved. Starting a new range.');
  }
  return { start, end: clicked, notice: null };
}

export const isInRange = (date, start, end) => Boolean(start && end && date >= start && date <= end);

export function formatLong(iso) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export function describeRange(start, end) {
  if (!start) return 'Select a pickup day';
  if (!end) return `${formatLong(start)} – select a return day (or click it again for a one-day loan)`;
  const n = inclusiveLength(start, end);
  return `${formatLong(start)} to ${formatLong(end)} (${n} day${n === 1 ? '' : 's'})`;
}
