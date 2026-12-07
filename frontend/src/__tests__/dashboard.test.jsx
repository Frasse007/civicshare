import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderApp } from '../test/render.jsx';
import App from '../App.jsx';
import { ApiError } from '../api/client.js';
import { makeListResponse, member, admin, makeReservation } from '../test/fixtures.js';
import * as authApi from '../api/authApi.js';
import * as toolsApi from '../api/toolsApi.js';
import * as resApi from '../api/reservationsApi.js';

vi.mock('../api/authApi.js');
vi.mock('../api/weatherApi.js');
vi.mock('../api/reservationsApi.js');
vi.mock('../api/toolsApi.js', async (orig) => ({ ...(await orig()), fetchTools: vi.fn(), fetchTool: vi.fn(), updateToolStatus: vi.fn() }));

const overdue = makeReservation({
  id: 1, phase: 'overdue', status: 'active', startDate: '2026-11-25', endDate: '2026-12-03', daysOverdue: 3,
  returnInstructions: 'Overdue by 3 days. Please return the tool to Maple Street Garage as soon as you can.',
  tool: { id: 4, name: 'Gas Leaf Blower', emoji: '🍂', pickupStation: 'Maple Street Garage' },
});
const active = makeReservation({
  id: 2, phase: 'active', status: 'active', startDate: '2026-12-05', endDate: '2026-12-08',
  returnInstructions: 'Return by 2026-12-08 to Maple Street Garage, cleaned and with all accessories.',
  tool: { id: 6, name: 'Hammer Drill', emoji: '🔩', pickupStation: 'Maple Street Garage' },
});
const upcoming = makeReservation({ id: 3, phase: 'upcoming', status: 'pending', note: 'Gutters' });
const returned = makeReservation({ id: 4, phase: 'past', status: 'returned', startDate: '2026-11-01', endDate: '2026-11-02', tool: { id: 1, name: 'Pressure Washer', emoji: '💦' } });
const cancelledByMaintenance = makeReservation({ id: 5, phase: 'past', status: 'cancelled', cancelReason: 'tool_maintenance', tool: { id: 2, name: 'Tile Wet Saw', emoji: '🧱' } });

const mine = (data) => ({ data, summary: {}, today: '2026-12-06' });
const noNotes = { data: [], meta: { unread: 0 } };

beforeEach(() => {
  vi.resetAllMocks();
  authApi.fetchCurrentUser.mockResolvedValue(member);
  toolsApi.fetchTools.mockResolvedValue(makeListResponse());
  resApi.fetchNotifications.mockResolvedValue(noNotes);
});

describe('route protection', () => {
  it('sends anonymous visitors to the login page', async () => {
    authApi.fetchCurrentUser.mockRejectedValue(new ApiError('no', { status: 401 }));
    renderApp(<App />, { route: '/dashboard' });
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
  });

  it('shows members the dashboard but an "Admins only" page for the loan desk', async () => {
    resApi.fetchMyReservations.mockResolvedValue(mine([]));
    const first = renderApp(<App />, { route: '/dashboard' });
    expect(await screen.findByRole('heading', { name: /Hi, Maya/ })).toBeInTheDocument();
    first.unmount();
    renderApp(<App />, { route: '/admin/loans' });
    expect(await screen.findByRole('heading', { name: 'Admins only' })).toBeInTheDocument();
    expect(resApi.fetchAllReservations).not.toHaveBeenCalled();
  });

  it('only shows nav links the user may use', async () => {
    resApi.fetchMyReservations.mockResolvedValue(mine([]));
    const first = renderApp(<App />, { route: '/dashboard' });
    await screen.findByRole('heading', { name: /Hi, Maya/ });
    expect(screen.getByRole('link', { name: 'My reservations' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Loan desk' })).toBeNull();
    first.unmount();

    authApi.fetchCurrentUser.mockResolvedValue(admin);
    renderApp(<App />, { route: '/dashboard' });
    expect(await screen.findByRole('link', { name: 'Loan desk' })).toBeInTheDocument();
  });
});

describe('member dashboard (FPC-5)', () => {
  it('groups reservations into overdue, active, upcoming and past', async () => {
    resApi.fetchMyReservations.mockResolvedValue(mine([overdue, active, upcoming, returned, cancelledByMaintenance]));
    renderApp(<App />, { route: '/dashboard' });
    for (const title of ['Overdue', 'Active loans', 'Upcoming', 'Past']) {
      expect(await screen.findByRole('heading', { name: new RegExp(`^${title}`) })).toBeInTheDocument();
    }
    expect(within(screen.getByTestId('reservation-2')).getByText('Hammer Drill')).toBeInTheDocument();
    expect(within(screen.getByTestId('reservation-5')).getByText(/tool went under maintenance/)).toBeInTheDocument();
  });

  it('puts overdue loans first, in red, with the return instructions', async () => {
    resApi.fetchMyReservations.mockResolvedValue(mine([active, overdue]));
    renderApp(<App />, { route: '/dashboard' });
    const card = await screen.findByTestId('reservation-1');
    expect(card).toHaveClass('resv--overdue');
    expect(within(card).getByRole('alert')).toHaveTextContent(/Overdue by 3 days.*Maple Street Garage/);
    expect(within(card).getByText('Overdue')).toHaveClass('tag--bad');
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings.findIndex((t) => t.startsWith('Overdue'))).toBeLessThan(headings.findIndex((t) => t.startsWith('Active')));
    expect(screen.getByRole('heading', { name: /^Overdue/ })).toHaveClass('dash__h--bad');
  });

  it('hides the overdue section when nothing is overdue and shows return instructions for active loans', async () => {
    resApi.fetchMyReservations.mockResolvedValue(mine([active]));
    renderApp(<App />, { route: '/dashboard' });
    expect(await screen.findByText(/Return by 2026-12-08/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Overdue/ })).toBeNull();
    expect(screen.getByText('No upcoming reservations.')).toBeInTheDocument();
  });

  it('shows an empty state for a new member', async () => {
    resApi.fetchMyReservations.mockResolvedValue(mine([]));
    renderApp(<App />, { route: '/dashboard' });
    expect(await screen.findByText('No reservations yet')).toBeInTheDocument();
  });

  it('shows a retryable error', async () => {
    resApi.fetchMyReservations.mockRejectedValueOnce(new ApiError('Boom', { status: 500 })).mockResolvedValue(mine([upcoming]));
    renderApp(<App />, { route: '/dashboard' });
    expect(await screen.findByRole('alert')).toHaveTextContent('Boom');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('reservation-3')).toBeInTheDocument();
  });

  it('lets the member cancel a pending reservation and refreshes the list', async () => {
    resApi.fetchMyReservations.mockResolvedValueOnce(mine([upcoming])).mockResolvedValue(mine([{ ...upcoming, status: 'cancelled', phase: 'past' }]));
    resApi.cancelReservation.mockResolvedValue({});
    renderApp(<App />, { route: '/dashboard' });
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel reservation' }));
    expect(resApi.cancelReservation).toHaveBeenCalledWith(3);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Cancel reservation' })).toBeNull());
    expect(screen.getByText(/Cancelled/)).toBeInTheDocument();
  });

  it('does not offer cancel for active loans, and surfaces cancel failures', async () => {
    resApi.fetchMyReservations.mockResolvedValue(mine([active, upcoming]));
    resApi.cancelReservation.mockRejectedValue(new ApiError('Cannot cancel a reservation that is active', { status: 409 }));
    renderApp(<App />, { route: '/dashboard' });
    await screen.findByTestId('reservation-2');
    expect(within(screen.getByTestId('reservation-2')).queryByRole('button')).toBeNull();
    await userEvent.click(within(screen.getByTestId('reservation-3')).getByRole('button', { name: 'Cancel reservation' }));
    expect(await screen.findByText('Cannot cancel a reservation that is active')).toBeInTheDocument();
  });

  it('lists notifications and marks them read', async () => {
    resApi.fetchMyReservations.mockResolvedValue(mine([upcoming]));
    const note = { id: 9, type: 'reservation.cancelled', title: 'Reservation cancelled', message: 'Saw is under maintenance.', readAt: null };
    resApi.fetchNotifications.mockResolvedValueOnce({ data: [note], meta: { unread: 1 } }).mockResolvedValue({ data: [{ ...note, readAt: 'x' }], meta: { unread: 0 } });
    resApi.markNotificationRead.mockResolvedValue({});
    renderApp(<App />, { route: '/dashboard' });
    expect(await screen.findByText('Saw is under maintenance.')).toBeInTheDocument();
    expect(screen.getByText('1 new')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Mark "Reservation cancelled" as read/ }));
    expect(resApi.markNotificationRead).toHaveBeenCalledWith(9);
    await waitFor(() => expect(screen.queryByText('1 new')).toBeNull());
  });

  it('marks all notifications read', async () => {
    resApi.fetchMyReservations.mockResolvedValue(mine([upcoming]));
    const n = (id) => ({ id, type: 'x', title: `T${id}`, message: `M${id}`, readAt: null });
    resApi.fetchNotifications.mockResolvedValueOnce({ data: [n(1), n(2)], meta: { unread: 2 } }).mockResolvedValue(noNotes);
    resApi.markAllNotificationsRead.mockResolvedValue({ updated: 2 });
    renderApp(<App />, { route: '/dashboard' });
    await userEvent.click(await screen.findByRole('button', { name: 'Mark all read' }));
    expect(resApi.markAllNotificationsRead).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText('M1')).toBeNull());
  });
});

describe('admin loan desk', () => {
  const row = (over) => makeReservation({ user: { id: 2, name: 'Maya Member' }, ...over });
  const page = (data, meta = {}) => ({ data, meta: { total: data.length, page: 1, pageSize: 10, totalPages: 1, ...meta } });

  beforeEach(() => authApi.fetchCurrentUser.mockResolvedValue(admin));

  it('lists pending reservations by default with borrower names', async () => {
    resApi.fetchAllReservations.mockResolvedValue(page([row({ id: 7 })]));
    renderApp(<App />, { route: '/admin/loans' });
    expect(await screen.findByText(/Maya Member/)).toBeInTheDocument();
    expect(resApi.fetchAllReservations).toHaveBeenCalledWith({ status: 'pending', page: 1, pageSize: 10 }, expect.anything());
  });

  it('checks a tool out and refreshes', async () => {
    resApi.fetchAllReservations.mockResolvedValueOnce(page([row({ id: 7 })])).mockResolvedValue(page([]));
    resApi.pickupReservation.mockResolvedValue({});
    renderApp(<App />, { route: '/admin/loans' });
    await userEvent.click(await screen.findByRole('button', { name: 'Check out' }));
    expect(resApi.pickupReservation).toHaveBeenCalledWith(7);
    expect(await screen.findByText('Nothing here')).toBeInTheDocument();
  });

  it('checks a tool back in, flags overdue loans, and cancels pending ones', async () => {
    resApi.fetchAllReservations.mockResolvedValue(page([row({ id: 8, status: 'active', phase: 'overdue', daysOverdue: 2 }), row({ id: 9 })]));
    resApi.returnReservation.mockResolvedValue({});
    resApi.cancelReservation.mockResolvedValue({});
    renderApp(<App />, { route: '/admin/loans' });
    expect(await screen.findByText(/2 day\(s\) overdue/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check in' }));
    expect(resApi.returnReservation).toHaveBeenCalledWith(8);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' })); // list reloads after check-in
    expect(resApi.cancelReservation).toHaveBeenCalledWith(9);
  });

  it('shows action failures (e.g. pickup before the start date)', async () => {
    resApi.fetchAllReservations.mockResolvedValue(page([row({ id: 7 })]));
    resApi.pickupReservation.mockRejectedValue(new ApiError('Pickup opens on 2026-12-08', { status: 409 }));
    renderApp(<App />, { route: '/admin/loans' });
    await userEvent.click(await screen.findByRole('button', { name: 'Check out' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Pickup opens on 2026-12-08');
  });

  it('filters by status and resets to page 1; pages through results', async () => {
    resApi.fetchAllReservations.mockResolvedValue(page([row({ id: 7 })], { totalPages: 3 }));
    renderApp(<App />, { route: '/admin/loans' });
    await userEvent.click(await screen.findByRole('button', { name: 'Next →' }));
    await waitFor(() => expect(resApi.fetchAllReservations).toHaveBeenLastCalledWith({ status: 'pending', page: 2, pageSize: 10 }, expect.anything()));
    await userEvent.click(screen.getByRole('button', { name: 'Checked out' }));
    await waitFor(() => expect(resApi.fetchAllReservations).toHaveBeenLastCalledWith({ status: 'active', page: 1, pageSize: 10 }, expect.anything()));
    expect(screen.getByRole('button', { name: 'Checked out' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows a retryable error', async () => {
    resApi.fetchAllReservations.mockRejectedValueOnce(new ApiError('Boom', { status: 500 })).mockResolvedValue(page([]));
    renderApp(<App />, { route: '/admin/loans' });
    expect(await screen.findByRole('alert')).toHaveTextContent('Boom');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Nothing here')).toBeInTheDocument();
  });
});

describe('api module', () => {
  it('builds the expected requests', async () => {
    const actual = await vi.importActual('../api/reservationsApi.js');
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ data: { ok: true } }) });
    vi.stubGlobal('fetch', fetchMock);
    await actual.fetchAvailability(3, { from: '2026-12-06', to: '' });
    await actual.createReservation({ toolId: 3 });
    await actual.cancelReservation(4);
    await actual.pickupReservation(4);
    await actual.returnReservation(4);
    await actual.fetchAllReservations({ status: 'pending', page: 2, toolId: undefined });
    await actual.markNotificationRead(5);
    await actual.markAllNotificationsRead();
    const calls = fetchMock.mock.calls.map(([url, o]) => `${o.method} ${url}`);
    expect(calls).toEqual([
      'GET /api/tools/3/availability?from=2026-12-06',
      'POST /api/reservations',
      'PATCH /api/reservations/4/cancel',
      'POST /api/reservations/4/pickup',
      'POST /api/reservations/4/return',
      'GET /api/reservations?status=pending&page=2',
      'PATCH /api/notifications/5/read',
      'POST /api/notifications/read-all',
    ]);
    vi.unstubAllGlobals();
  });

  it('ApiError keeps the server error code and request id for support', async () => {
    const { request } = await vi.importActual('../api/client.js');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false, status: 409, json: async () => ({ error: { code: 'CONFLICT', message: 'Taken', requestId: 'abc-123' } }),
    }));
    await expect(request('/x')).rejects.toMatchObject({ status: 409, code: 'CONFLICT', requestId: 'abc-123', message: 'Taken' });
    vi.unstubAllGlobals();
  });
});

