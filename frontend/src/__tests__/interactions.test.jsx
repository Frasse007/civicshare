import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderApp } from '../test/render.jsx';
import App from '../App.jsx';
import { ApiError } from '../api/client.js';
import { makeTool, makeListResponse, member, admin } from '../test/fixtures.js';
import * as authApi from '../api/authApi.js';
import * as toolsApi from '../api/toolsApi.js';
import { request } from '../api/client.js';

vi.mock('../api/authApi.js');
vi.mock('../api/weatherApi.js');
vi.mock('../api/toolsApi.js', async (orig) => ({ ...(await orig()), fetchTools: vi.fn(), fetchTool: vi.fn(), updateToolStatus: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  authApi.fetchCurrentUser.mockRejectedValue(new ApiError('no', { status: 401 }));
  toolsApi.fetchTools.mockResolvedValue(makeListResponse());
});

describe('admin status control', () => {
  const result = (over, cancelled = 0) => ({ tool: makeTool(over), cancelledReservations: cancelled });

  it('shows the three states and marks the current one as pressed', async () => {
    authApi.fetchCurrentUser.mockResolvedValue(admin);
    toolsApi.fetchTool.mockResolvedValue(makeTool({ status: 'borrowed' }));
    renderApp(<App />, { route: '/tools/1' });
    expect(await screen.findByRole('button', { name: 'In use' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Available' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Under maintenance' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('returns an in-use tool to available straight away (no confirmation needed)', async () => {
    authApi.fetchCurrentUser.mockResolvedValue(admin);
    toolsApi.fetchTool.mockResolvedValue(makeTool({ status: 'borrowed' }));
    toolsApi.updateToolStatus.mockResolvedValue(result({ status: 'available' }));
    renderApp(<App />, { route: '/tools/1' });
    await userEvent.click(await screen.findByRole('button', { name: 'Available' }));
    expect(toolsApi.updateToolStatus).toHaveBeenCalledWith(1, 'available');
    expect(await screen.findByText('Status updated to Available.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Available' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('marks a tool In use', async () => {
    authApi.fetchCurrentUser.mockResolvedValue(admin);
    toolsApi.fetchTool.mockResolvedValue(makeTool());
    toolsApi.updateToolStatus.mockResolvedValue(result({ status: 'borrowed' }));
    renderApp(<App />, { route: '/tools/1' });
    await userEvent.click(await screen.findByRole('button', { name: 'In use' }));
    expect(toolsApi.updateToolStatus).toHaveBeenCalledWith(1, 'borrowed');
    expect(await screen.findByText('Status updated to In use.')).toBeInTheDocument();
  });

  it('brings a tool back from maintenance', async () => {
    authApi.fetchCurrentUser.mockResolvedValue(admin);
    toolsApi.fetchTool.mockResolvedValue(makeTool({ status: 'maintenance' }));
    toolsApi.updateToolStatus.mockResolvedValue(result({ status: 'available' }));
    renderApp(<App />, { route: '/tools/1' });
    await userEvent.click(await screen.findByRole('button', { name: 'Available' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Available' })).toHaveAttribute('aria-pressed', 'true'));
  });

  it('asks before moving to maintenance, and "Keep as is" changes nothing', async () => {
    authApi.fetchCurrentUser.mockResolvedValue(admin);
    toolsApi.fetchTool.mockResolvedValue(makeTool());
    renderApp(<App />, { route: '/tools/1' });
    await userEvent.click(await screen.findByRole('button', { name: 'Under maintenance' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent(/pending reservations will be cancelled/);
    await userEvent.click(screen.getByRole('button', { name: 'Keep as is' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(toolsApi.updateToolStatus).not.toHaveBeenCalled();
  });

  it('reports how many bookings were cancelled (plural and singular) and when there were none', async () => {
    authApi.fetchCurrentUser.mockResolvedValue(admin);
    toolsApi.fetchTool.mockResolvedValue(makeTool());
    toolsApi.updateToolStatus.mockResolvedValueOnce(result({ status: 'maintenance' }, 3));
    renderApp(<App />, { route: '/tools/1' });
    await userEvent.click(await screen.findByRole('button', { name: 'Under maintenance' }));
    await userEvent.click(screen.getByRole('button', { name: /Yes, cancel bookings/ }));
    expect(await screen.findByText(/3 pending reservations were cancelled and the borrowers were notified/)).toBeInTheDocument();
  });

  it('uses the singular wording for one cancelled booking', async () => {
    authApi.fetchCurrentUser.mockResolvedValue(admin);
    toolsApi.fetchTool.mockResolvedValue(makeTool());
    toolsApi.updateToolStatus.mockResolvedValue(result({ status: 'maintenance' }, 1));
    renderApp(<App />, { route: '/tools/1' });
    await userEvent.click(await screen.findByRole('button', { name: 'Under maintenance' }));
    await userEvent.click(screen.getByRole('button', { name: /Yes, cancel bookings/ }));
    expect(await screen.findByText(/1 pending reservation was cancelled and the borrower was notified/)).toBeInTheDocument();
  });

  it('says so when there was nothing to cancel', async () => {
    authApi.fetchCurrentUser.mockResolvedValue(admin);
    toolsApi.fetchTool.mockResolvedValue(makeTool());
    toolsApi.updateToolStatus.mockResolvedValue(result({ status: 'maintenance' }, 0));
    renderApp(<App />, { route: '/tools/1' });
    await userEvent.click(await screen.findByRole('button', { name: 'Under maintenance' }));
    await userEvent.click(screen.getByRole('button', { name: /Yes, cancel bookings/ }));
    expect(await screen.findByText(/no pending reservations to cancel/)).toBeInTheDocument();
  });
});

describe('filter bar', () => {
  it('"Clear filters" is disabled until a filter is set, then resets the search box too', async () => {
    renderApp(<App />, { route: '/catalog' });
    await screen.findByText('Test Ladder');
    const clear = screen.getByRole('button', { name: 'Clear filters' });
    expect(clear).toBeDisabled();
    await userEvent.type(screen.getByRole('searchbox'), 'saw');
    await waitFor(() => expect(clear).toBeEnabled());
    await userEvent.click(clear);
    expect(screen.getByRole('searchbox')).toHaveValue('');
  });
  it('restores filters when returning to the catalog (state survives navigation)', async () => {
    toolsApi.fetchTool.mockResolvedValue(makeTool());
    renderApp(<App />, { route: '/catalog' });
    await screen.findByText('Test Ladder');
    await userEvent.selectOptions(screen.getByLabelText('Category'), 'Ladders');
    await userEvent.click(await screen.findByRole('link', { name: /Test Ladder/ }));
    await userEvent.click(await screen.findByRole('link', { name: /Back to catalog/ }));
    expect(await screen.findByLabelText('Category')).toHaveValue('Ladders');
  });
});

describe('api modules', () => {
  it('auth API helpers hit the documented endpoints and unwrap the user', async () => {
    const actual = await vi.importActual('../api/authApi.js');
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ user: member }) });
    vi.stubGlobal('fetch', fetchMock);
    expect(await actual.loginRequest({ email: 'a', password: 'b' })).toEqual(member);
    expect(await actual.registerRequest({ name: 'n', email: 'a', password: 'b' })).toEqual(member);
    expect(await actual.fetchCurrentUser()).toEqual(member);
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(['/api/auth/login', '/api/auth/register', '/api/auth/me']);
    fetchMock.mockResolvedValue({ ok: true, status: 204 });
    expect(await actual.logoutRequest()).toBeNull();
  });
  it('tools API helpers unwrap { data }', async () => {
    const actual = await vi.importActual('../api/toolsApi.js');
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ data: makeTool() }) });
    vi.stubGlobal('fetch', fetchMock);
    expect((await actual.fetchTool(1)).name).toBe('Test Ladder');
    expect(await actual.updateToolStatus(1, 'maintenance')).toMatchObject({ tool: { id: 1 }, cancelledReservations: 0 });
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: 'PATCH', body: '{"status":"maintenance"}' });
    await request('/tools');
  });
});
