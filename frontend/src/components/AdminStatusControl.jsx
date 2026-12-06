import { useState } from 'react';
import { updateToolStatus } from '../api/toolsApi.js';

const OPTIONS = [
  { value: 'available', label: 'Available' },
  { value: 'borrowed', label: 'In use' },
  { value: 'maintenance', label: 'Under maintenance' },
];

/**
 * Inventory-manager control (rendered only for admins; the API enforces it again server-side).
 * Three explicit states. Choosing Under maintenance asks for confirmation first because the server
 * cancels the tool's future pending reservations and notifies each borrower; the result says how many.
 */
export default function AdminStatusControl({ tool, onUpdated }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [confirming, setConfirming] = useState(false);

  async function change(status) {
    setSaving(true);
    setError('');
    setMessage('');
    setConfirming(false);
    try {
      const { tool: updated, cancelledReservations } = await updateToolStatus(tool.id, status);
      onUpdated(updated);
      if (status === 'maintenance') {
        setMessage(
          cancelledReservations > 0
            ? `Under maintenance. ${cancelledReservations} pending reservation${cancelledReservations === 1 ? ' was' : 's were'} cancelled and the borrower${cancelledReservations === 1 ? ' was' : 's were'} notified.`
            : 'Under maintenance. There were no pending reservations to cancel.',
        );
      } else {
        setMessage(`Status updated to ${OPTIONS.find((o) => o.value === status).label}.`);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  function choose(status) {
    if (status === tool.status) return;
    if (status === 'maintenance') setConfirming(true);
    else change(status);
  }

  return (
    <section className="panel panel--admin" aria-labelledby="admin-title">
      <h2 id="admin-title" className="panel__title">Inventory manager</h2>
      <div className="seg" role="group" aria-label="Tool status">
        {OPTIONS.map((o) => (
          <button
            key={o.value}
            type="button"
            className={`seg__btn ${tool.status === o.value ? 'seg__btn--on' : ''}`}
            aria-pressed={tool.status === o.value}
            disabled={saving}
            onClick={() => choose(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>

      {confirming && (
        <div className="alert alert--error confirm" role="alertdialog" aria-labelledby="confirm-title">
          <p id="confirm-title"><strong>Move {tool.name} to maintenance?</strong> Its future pending reservations will be cancelled and borrowers notified.</p>
          <div className="admin-actions">
            <button type="button" className="btn btn--danger btn--sm" disabled={saving} onClick={() => change('maintenance')}>Yes, cancel bookings and continue</button>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setConfirming(false)}>Keep as is</button>
          </div>
        </div>
      )}
      {message && <p className="alert alert--info" role="status">{message}</p>}
      {error && <p className="alert alert--error" role="alert">{error}</p>}
    </section>
  );
}
