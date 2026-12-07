import { formatLong } from '../utils/calendar.js';

/**
 * Badge shown inside the booking modal for the chosen window.
 * warning -> orange badge listing each affected day; ok -> green; unknown -> neutral note.
 */
export default function WeatherWarning({ assessment, loading, failed }) {
  if (loading) return <p className="wx wx--note" aria-live="polite">Checking the forecast…</p>;
  if (failed) return <p className="wx wx--note" role="status">Weather is unavailable right now. You can still book.</p>;
  if (!assessment || assessment.total === 0) return null;

  const { status, issues, covered, total } = assessment;
  if (status === 'unknown') {
    return <p className="wx wx--note" role="status">No forecast yet for these dates (Open-Meteo looks about a week ahead).</p>;
  }
  const partial = covered < total ? ` Forecast covers ${covered} of ${total} days.` : '';

  if (status === 'warning') {
    return (
      <div className="wx wx--warn" role="alert">
        <p className="wx__badge"><span aria-hidden="true">⚠️</span> Weather warning</p>
        <ul className="wx__list">
          {issues.map((i) => <li key={i.date}><strong>{formatLong(i.date)}:</strong> {i.reasons.join('; ')}</li>)}
        </ul>
        <p className="wx__foot">This tool is used outdoors. You can still reserve, but consider other dates.{partial}</p>
      </div>
    );
  }
  return <p className="wx wx--ok" role="status"><span aria-hidden="true">✅</span> Good weather expected for your dates.{partial}</p>;
}
