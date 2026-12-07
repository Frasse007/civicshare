import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.js';

/**
 * Route guard used as a layout route. Waits for the session check, sends anonymous visitors to /login
 * (remembering where they were headed) and with `adminOnly`, shows a 403 page to non-admins.
 * The API enforces the same rules, this only avoids showing screens that would just fail.
 */
export default function ProtectedRoute({ adminOnly = false }) {
  const { status, isAdmin } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <p className="muted" aria-live="polite">Checking your session…</p>;
  if (status !== 'authenticated') return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (adminOnly && !isAdmin) {
    return (
      <section className="center-card">
        <p className="center-card__emoji" aria-hidden="true">🔒</p>
        <h1>Admins only</h1>
        <p>You do not have permission to view this page.</p>
      </section>
    );
  }
  return <Outlet />;
}
