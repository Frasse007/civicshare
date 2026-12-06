import { useState } from 'react';
import { EmptyState, ErrorState } from '../components/StateMessage.jsx';
import Pagination from '../components/Pagination.jsx';
import { cancelReservation, fetchAllReservations, pickupReservation, returnReservation } from '../api/reservationsApi.js';
import { useAsyncResource } from '../hooks/useAsyncResource.js';
import { formatLong } from '../utils/calendar.js';

const FILTERS = [
  { value: '', label: 'All' },
  { value: 'pending', label: 'Pending pickup' },
  { value: 'active', label: 'Checked out' },
  { value: 'returned', label: 'Returned' },
  { value: 'cancelled', label: 'Cancelled' },
];

// Admin loan desk: check tools out and back in, or cancel a booking. Admin-only route.
export default function AdminLoansPage() {
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState('');

  const list = useAsyncResource((signal) => fetchAllReservations({ status, page, pageSize: 10 }, signal), `${status}|${page}`);

  async function act(fn, reservation) {
    setBusyId(reservation.id);
    setActionError('');
    try {
      await fn(reservation.id);
      list.retry();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="dash">
      <header className="dash__head"><h1>Loan desk</h1></header>
      <div className="seg" role="group" aria-label="Filter by status">
        {FILTERS.map((f) => (
          <button key={f.value} type="button" className={`seg__btn ${status === f.value ? 'seg__btn--on' : ''}`} aria-pressed={status === f.value}
            onClick={() => { setStatus(f.value); setPage(1); }}>
            {f.label}
          </button>
        ))}
      </div>

      {actionError && <p className="alert alert--error" role="alert">{actionError}</p>}
      {list.status === 'loading' && <p className="muted" aria-live="polite">Loading…</p>}
      {list.status === 'error' && <ErrorState message={list.error.message} onRetry={list.retry} />}
      {list.status === 'success' && list.data.data.length === 0 && <EmptyState title="Nothing here">No reservations match this filter.</EmptyState>}
      {list.status === 'success' && list.data.data.length > 0 && (
        <>
          <ul className="resv-list">
            {list.data.data.map((r) => (
              <li key={r.id} className={`resv resv--${r.phase}`}>
                <div className="resv__emoji" aria-hidden="true">{r.tool?.emoji}</div>
                <div className="resv__main">
                  <div className="resv__top">
                    <h3 className="resv__name">{r.tool?.name}</h3>
                    <span className="tag tag--muted">{r.status}</span>
                  </div>
                  <p className="resv__dates">{r.user?.name} · {formatLong(r.startDate)} to {formatLong(r.endDate)}{r.phase === 'overdue' && ` · ${r.daysOverdue} day(s) overdue`}</p>
                  {r.note && <p className="muted resv__note">Note: {r.note}</p>}
                  <div className="admin-actions">
                    {r.status === 'pending' && <button type="button" className="btn btn--primary btn--sm" disabled={busyId === r.id} onClick={() => act(pickupReservation, r)}>Check out</button>}
                    {r.status === 'active' && <button type="button" className="btn btn--primary btn--sm" disabled={busyId === r.id} onClick={() => act(returnReservation, r)}>Check in</button>}
                    {r.status === 'pending' && <button type="button" className="btn btn--ghost btn--sm" disabled={busyId === r.id} onClick={() => act(cancelReservation, r)}>Cancel</button>}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <Pagination page={list.data.meta.page} totalPages={list.data.meta.totalPages} onChange={setPage} />
        </>
      )}
    </div>
  );
}
