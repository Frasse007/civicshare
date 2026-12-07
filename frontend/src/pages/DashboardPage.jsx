import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import ReservationCard from '../components/ReservationCard.jsx';
import { EmptyState, ErrorState } from '../components/StateMessage.jsx';
import {
  cancelReservation, fetchMyReservations, fetchNotifications, markAllNotificationsRead, markNotificationRead,
} from '../api/reservationsApi.js';
import { useAsyncResource } from '../hooks/useAsyncResource.js';
import { useAuth } from '../hooks/useAuth.js';

const SECTIONS = [
  { phase: 'overdue', title: 'Overdue', empty: null },
  { phase: 'active', title: 'Active loans', empty: 'Nothing checked out right now.' },
  { phase: 'upcoming', title: 'Upcoming', empty: 'No upcoming reservations.' },
  { phase: 'past', title: 'Past', empty: 'Nothing here yet.' },
];

/** Member dashboard (FPC-5): reservations bucketed by phase, overdue first and in red, plus notifications. */
export default function DashboardPage() {
  const { user } = useAuth();
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState('');

  const resv = useAsyncResource((signal) => fetchMyReservations(signal), 'mine');
  const notes = useAsyncResource((signal) => fetchNotifications(signal), 'notes');

  const cancel = useCallback(async (reservation) => {
    setBusyId(reservation.id);
    setActionError('');
    try {
      await cancelReservation(reservation.id);
      resv.retry();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusyId(null);
    }
  }, [resv]);

  async function readOne(id) {
    await markNotificationRead(id).catch(() => {});
    notes.retry();
  }
  async function readAll() {
    await markAllNotificationsRead().catch(() => {});
    notes.retry();
  }

  return (
    <div className="dash">
      <header className="dash__head">
        <h1>Hi, {user.name.split(' ')[0]}</h1>
        <Link to="/catalog" className="btn btn--primary">Browse tools</Link>
      </header>

      {notes.status === 'success' && notes.data.data.length > 0 && (
        <section className="panel" aria-labelledby="notes-title">
          <div className="panel__row">
            <h2 id="notes-title" className="panel__title">
              Notifications {notes.data.meta.unread > 0 && <span className="pill pill--count">{notes.data.meta.unread} new</span>}
            </h2>
            {notes.data.meta.unread > 0 && <button type="button" className="btn btn--ghost btn--sm" onClick={readAll}>Mark all read</button>}
          </div>
          <ul className="notes">
            {notes.data.data.slice(0, 5).map((n) => (
              <li key={n.id} className={n.readAt ? 'notes__item' : 'notes__item notes__item--new'}>
                <div>
                  <strong>{n.title}</strong>
                  <p>{n.message}</p>
                </div>
                {!n.readAt && <button type="button" className="btn btn--ghost btn--sm" onClick={() => readOne(n.id)} aria-label={`Mark "${n.title}" as read`}>Mark read</button>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {actionError && <p className="alert alert--error" role="alert">{actionError}</p>}
      {resv.status === 'loading' && <p className="muted" aria-live="polite">Loading your reservations…</p>}
      {resv.status === 'error' && <ErrorState message={resv.error.message} onRetry={resv.retry} />}
      {resv.status === 'success' && resv.data.data.length === 0 && (
        <EmptyState title="No reservations yet">Find a tool in the catalog and reserve it for the days you need.</EmptyState>
      )}
      {resv.status === 'success' && resv.data.data.length > 0 && SECTIONS.map(({ phase, title, empty }) => {
        const items = resv.data.data.filter((r) => r.phase === phase);
        if (items.length === 0 && (phase === 'overdue' || !empty)) return null;
        return (
          <section key={phase} className="dash__section" aria-labelledby={`sec-${phase}`}>
            <h2 id={`sec-${phase}`} className={phase === 'overdue' ? 'dash__h dash__h--bad' : 'dash__h'}>
              {title} <span className="dash__count">{items.length}</span>
            </h2>
            {items.length === 0 ? <p className="muted">{empty}</p> : (
              <ul className="resv-list">
                {items.map((r) => <ReservationCard key={r.id} reservation={r} onCancel={cancel} busy={busyId === r.id} />)}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
