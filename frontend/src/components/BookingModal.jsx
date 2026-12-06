import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import DateRangeCalendar from './DateRangeCalendar.jsx';
import WeatherWarning from './WeatherWarning.jsx';
import { ErrorState } from './StateMessage.jsx';
import { createReservation, fetchAvailability } from '../api/reservationsApi.js';
import { fetchForecast } from '../api/weatherApi.js';
import { useAsyncResource } from '../hooks/useAsyncResource.js';
import { describeRange } from '../utils/calendar.js';
import { assessBookingWeather } from '../utils/weatherWarning.js';

const NOTE_MAX = 300;

/**
 * Reservation flow: pick dates on the calendar, see the weather for them, confirm.
 * The server is the source of truth: if someone books the same days first, it shows the 409 message,
 * refresh the calendar and keep the dialog open so the member can pick other days.
 */
export default function BookingModal({ tool, onClose, onBooked }) {
  const dialogRef = useRef(null);
  const [range, setRange] = useState({ start: null, end: null });
  const [notice, setNotice] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [booked, setBooked] = useState(null);

  const availability = useAsyncResource((signal) => fetchAvailability(tool.id, {}, signal), tool.id);
  // Only outdoor (weather-sensitive) tools with known coordinates get a forecast check.
  const checksWeather = Boolean(tool.weatherSensitive) && Number.isFinite(tool.latitude) && Number.isFinite(tool.longitude);
  const forecast = useAsyncResource(
    (signal) => (checksWeather ? fetchForecast(tool.latitude, tool.longitude, signal) : Promise.resolve(null)),
    `${checksWeather}:${tool.latitude},${tool.longitude}`,
  );

  // Modal accessibility: focus the dialog on open, restore focus on close, Escape closes, Tab stays inside.
  useEffect(() => {
    const previous = document.activeElement;
    dialogRef.current?.focus();
    return () => previous?.focus?.();
  }, []);

  function handleKeyDown(event) {
    if (event.key === 'Escape') return onClose();
    if (event.key !== 'Tab') return undefined;
    const focusable = [...dialogRef.current.querySelectorAll('button:not([disabled]), textarea, a[href]')];
    if (focusable.length === 0) return undefined;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
    return undefined;
  }

  const assessment = useMemo(
    () => (range.start && forecast.status === 'success' && forecast.data ? assessBookingWeather(forecast.data, range.start, range.end) : null),
    [forecast.status, forecast.data, range.start, range.end],
  );

  function handleSelect({ start, end, notice: next }) {
    setRange({ start, end });
    setNotice(next ?? '');
    setFormError('');
    setFieldErrors({});
  }

  async function submit() {
    if (!range.start) return;
    setSubmitting(true);
    setFormError('');
    setFieldErrors({});
    try {
      const reservation = await createReservation({
        toolId: tool.id,
        startDate: range.start,
        endDate: range.end ?? range.start,
        note: note.trim() || undefined,
      });
      setBooked(reservation);
      onBooked?.(reservation);
    } catch (err) {
      setFormError(err.message);
      setFieldErrors(err.fieldErrors ?? {});
      if (err.status === 409) {
        // Someone else got there first (or the tool went into maintenance): reload the calendar.
        setRange({ start: null, end: null });
        availability.retry();
      }
    } finally {
      setSubmitting(false);
    }
  }

  const ready = Boolean(range.start) && !submitting;

  return (
    <div className="modal" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="modal__dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="booking-title"
        tabIndex={-1}
        ref={dialogRef}
        onKeyDown={handleKeyDown}
      >
        <header className="modal__head">
          <h2 id="booking-title">Reserve {tool.name}</h2>
          <button type="button" className="btn btn--ghost btn--sm modal__close" onClick={onClose} aria-label="Close booking dialog">✕</button>
        </header>

        {booked ? (
          <div className="modal__body" role="status">
            <p className="modal__done" aria-hidden="true">🎉</p>
            <h3>Reservation requested</h3>
            <p>
              {tool.name}: {describeRange(booked.startDate, booked.endDate)}. Pick it up at {tool.pickupStation}.
              It is <strong>pending</strong> until an inventory manager checks it out to you.
            </p>
            <div className="modal__actions">
              <Link to="/dashboard" className="btn btn--primary" onClick={onClose}>View my reservations</Link>
              <button type="button" className="btn btn--ghost" onClick={onClose}>Done</button>
            </div>
          </div>
        ) : (
          <div className="modal__body">
            {availability.status === 'loading' && <p className="muted" aria-live="polite">Loading availability…</p>}
            {availability.status === 'error' && <ErrorState message={availability.error.message} onRetry={availability.retry} />}
            {availability.status === 'success' && (
              <>
                {availability.data.maintenance ? (
                  <p className="alert alert--error" role="status">This tool is under maintenance, so no dates can be reserved right now.</p>
                ) : (
                  <p className="muted modal__hint">Pick a pickup day, then a return day. Greyed-out days are reserved or unavailable. Loans last up to {availability.data.rules.maxDays} days.</p>
                )}
                <DateRangeCalendar availability={availability.data} start={range.start} end={range.end} onChange={handleSelect} />
                <p className="modal__range" aria-live="polite">{describeRange(range.start, range.end)}</p>
                {notice && <p className="alert alert--info" role="status">{notice}</p>}

                {checksWeather && (
                  <WeatherWarning
                    assessment={assessment}
                    loading={Boolean(range.start) && forecast.status === 'loading'}
                    failed={Boolean(range.start) && forecast.status === 'error'}
                  />
                )}

                <div className="field">
                  <label htmlFor="booking-note">Note for the inventory manager (optional)</label>
                  <textarea id="booking-note" rows={2} maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} className="modal__note" />
                  <p className="field__hint">{note.length}/{NOTE_MAX}</p>
                  {fieldErrors.note && <p className="field__error">{fieldErrors.note}</p>}
                </div>

                {formError && <p className="alert alert--error" role="alert">{formError}</p>}
                <div className="modal__actions">
                  <button type="button" className="btn btn--primary btn--lg" disabled={!ready || availability.data.maintenance} onClick={submit}>
                    {submitting ? 'Reserving…' : 'Confirm reservation'}
                  </button>
                  <button type="button" className="btn btn--ghost btn--lg" onClick={onClose}>Cancel</button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
