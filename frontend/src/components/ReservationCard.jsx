import { formatLong } from '../utils/calendar.js';

const PHASE_META = {
  overdue: { label: 'Overdue', tone: 'bad' },
  active: { label: 'Active', tone: 'ok' },
  upcoming: { label: 'Upcoming', tone: 'info' },
  past: { label: 'Past', tone: 'muted' },
};

const STATUS_TEXT = { pending: 'Pending pickup', active: 'Checked out', returned: 'Returned', cancelled: 'Cancelled' };

// One reservation on the dashboard. Overdue ones are red and carry the server's return instructions.
export default function ReservationCard({ reservation, onCancel, busy }) {
  const phase = PHASE_META[reservation.phase];
  const canCancel = reservation.status === 'pending';
  const cancelledReason = reservation.status === 'cancelled' && reservation.cancelReason === 'tool_maintenance'
    ? ' (tool went under maintenance)' : '';
  return (
    <li className={`resv resv--${reservation.phase}`} data-testid={`reservation-${reservation.id}`}>
      <div className="resv__emoji" aria-hidden="true">{reservation.tool?.emoji ?? '🧰'}</div>
      <div className="resv__main">
        <div className="resv__top">
          <h3 className="resv__name">{reservation.tool?.name ?? 'Tool'}</h3>
          <span className={`tag tag--${phase.tone}`}>{phase.label}</span>
        </div>
        <p className="resv__dates">
          {formatLong(reservation.startDate)}{reservation.endDate !== reservation.startDate && ` to ${formatLong(reservation.endDate)}`}
          {' · '}{STATUS_TEXT[reservation.status]}{cancelledReason}
        </p>
        {reservation.returnInstructions && (
          <p className={`resv__note ${reservation.phase === 'overdue' ? 'resv__note--bad' : ''}`} role={reservation.phase === 'overdue' ? 'alert' : undefined}>
            {reservation.returnInstructions}
          </p>
        )}
        {reservation.note && <p className="muted resv__note">Note: {reservation.note}</p>}
        {canCancel && (
          <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => onCancel(reservation)}>Cancel reservation</button>
        )}
      </div>
    </li>
  );
}
