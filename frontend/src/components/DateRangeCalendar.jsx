import { useMemo, useRef, useState } from 'react';
import {
  addMonths, buildBlockedSet, compareMonths, disabledReason, isInRange, monthLabel, monthMatrix, monthOf,
  nextSelection, REASON_LABEL, formatLong, addDays,
} from '../utils/calendar.js';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Month-grid range picker. Presentational: the parent owns the selection and the availability data.
 * Reserved, past, too-far-ahead and (when the whole tool is down) every date are real `disabled` buttons.
 * Keyboard: Tab to the grid, then arrow keys move by day/week, Enter or Space selects.
 */
export default function DateRangeCalendar({ availability, start, end, onChange }) {
  const { today, rules, blockedRanges, maintenance } = availability;
  const blocked = useMemo(() => buildBlockedSet(blockedRanges), [blockedRanges]);
  const ctx = useMemo(() => ({ today, maxAdvanceDays: rules.maxAdvanceDays, blocked, maintenance }), [today, rules.maxAdvanceDays, blocked, maintenance]);

  const firstMonth = monthOf(today);
  const lastMonth = monthOf(addDays(today, rules.maxAdvanceDays));
  const [visible, setVisible] = useState(firstMonth);
  const gridRef = useRef(null);

  const canGoBack = compareMonths(visible, firstMonth) > 0;
  const canGoForward = compareMonths(visible, lastMonth) < 0;

  function pick(date) {
    onChange(nextSelection({ start, end }, date, ctx, rules.maxDays));
  }

  function handleKeyDown(event) {
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    const current = event.target.dataset?.date;
    if (!delta || !current) return;
    event.preventDefault();
    const target = addDays(current, delta);
    const node = gridRef.current?.querySelector(`[data-date="${target}"]`);
    if (node && !node.disabled) node.focus();
  }

  return (
    <div className="cal">
      <div className="cal__nav">
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setVisible((m) => addMonths(m, -1))} disabled={!canGoBack} aria-label="Previous month">‹</button>
        <h3 className="cal__title" aria-live="polite">{monthLabel(visible)}</h3>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setVisible((m) => addMonths(m, 1))} disabled={!canGoForward} aria-label="Next month">›</button>
      </div>

      <div className="cal__grid" role="grid" aria-label={`Choose dates, ${monthLabel(visible)}`} ref={gridRef} onKeyDown={handleKeyDown}>
        <div role="row" className="cal__row cal__row--head">
          {WEEKDAYS.map((d) => <div key={d} role="columnheader" className="cal__dow">{d}</div>)}
        </div>
        {monthMatrix(visible).map((week, wi) => (
          <div role="row" className="cal__row" key={wi}>
            {week.map((date, di) => {
              if (!date) return <div role="gridcell" key={di} className="cal__pad" />;
              const reason = disabledReason(date, ctx);
              const selectedEdge = date === start || date === end;
              const inRange = isInRange(date, start, end);
              const classes = ['cal__day'];
              if (reason) classes.push(`cal__day--off`, `cal__day--${reason}`);
              if (inRange) classes.push('cal__day--range');
              if (selectedEdge) classes.push('cal__day--edge');
              if (date === today) classes.push('cal__day--today');
              const label = `${formatLong(date)}${date === today ? ', today' : ''}${reason ? `, unavailable: ${REASON_LABEL[reason]}` : selectedEdge ? ', selected' : ', available'}`;
              return (
                <div role="gridcell" key={date} className="cal__cell" aria-selected={selectedEdge || inRange}>
                  <button
                    type="button"
                    className={classes.join(' ')}
                    data-date={date}
                    disabled={Boolean(reason)}
                    aria-label={label}
                    title={reason ? REASON_LABEL[reason] : undefined}
                    onClick={() => pick(date)}
                  >
                    {Number(date.slice(8))}
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <ul className="cal__legend" aria-label="Legend">
        <li><span className="cal__swatch cal__swatch--free" />Available</li>
        <li><span className="cal__swatch cal__swatch--sel" />Your dates</li>
        <li><span className="cal__swatch cal__swatch--booked" />Reserved or closed</li>
      </ul>
    </div>
  );
}
