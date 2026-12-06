import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderApp } from '../test/render.jsx';
import App from '../App.jsx';
import { ApiError } from '../api/client.js';
import { makeTool, makeListResponse, member, makeAvailability, makeReservation, makeForecastDay } from '../test/fixtures.js';
import * as authApi from '../api/authApi.js';
import * as toolsApi from '../api/toolsApi.js';
import * as weatherApi from '../api/weatherApi.js';
import * as resApi from '../api/reservationsApi.js';

vi.mock('../api/authApi.js');
vi.mock('../api/weatherApi.js');
vi.mock('../api/reservationsApi.js');
vi.mock('../api/toolsApi.js', async (orig) => ({ ...(await orig()), fetchTools: vi.fn(), fetchTool: vi.fn(), updateToolStatus: vi.fn() }));

const outdoorTool = makeTool({ weatherSensitive: true });
const forecast = [
  makeForecastDay('2026-12-06'),
  makeForecastDay('2026-12-07'),
  makeForecastDay('2026-12-08', { code: 63, label: 'Rain', precipChance: 85 }),
  makeForecastDay('2026-12-09', { wind: 33 }),
  makeForecastDay('2026-12-10'),
  makeForecastDay('2026-12-11'),
  makeForecastDay('2026-12-12'),
];

beforeEach(() => {
  vi.resetAllMocks();
  authApi.fetchCurrentUser.mockResolvedValue(member);
  toolsApi.fetchTools.mockResolvedValue(makeListResponse());
  toolsApi.fetchTool.mockResolvedValue(outdoorTool);
  weatherApi.fetchForecast.mockResolvedValue(forecast);
  resApi.fetchAvailability.mockResolvedValue(makeAvailability());
  resApi.createReservation.mockResolvedValue(makeReservation());
});

const day = (n) => screen.getByRole('button', { name: new RegExp(`, Dec ${n},`) });

async function openModal() {
  renderApp(<App />, { route: '/tools/1' });
  await userEvent.click(await screen.findByRole('button', { name: 'Reserve this tool' }));
  return screen.findByRole('dialog');
}

describe('reserve button', () => {
  it('sends anonymous visitors to log in instead', async () => {
    authApi.fetchCurrentUser.mockRejectedValue(new ApiError('no', { status: 401 }));
    renderApp(<App />, { route: '/tools/1' });
    expect(await screen.findByRole('link', { name: 'Log in to reserve' })).toHaveAttribute('href', '/login');
    expect(screen.queryByRole('button', { name: 'Reserve this tool' })).toBeNull();
  });

  it('is disabled while the tool is under maintenance', async () => {
    toolsApi.fetchTool.mockResolvedValue(makeTool({ status: 'maintenance' }));
    renderApp(<App />, { route: '/tools/1' });
    expect(await screen.findByRole('button', { name: 'Unavailable' })).toBeDisabled();
  });
});

describe('reservation calendar (FPC-4)', () => {
  it('disables reserved days, past days and keeps open days selectable', async () => {
    await openModal();
    await screen.findByRole('grid');
    [10, 11, 12].forEach((n) => expect(day(n)).toBeDisabled());
    expect(day(5)).toBeDisabled();
    expect(day(5)).toHaveAccessibleName(/unavailable: in the past/);
    expect(day(10)).toHaveAccessibleName(/unavailable: already reserved/);
    [6, 7, 8, 9, 13, 14].forEach((n) => expect(day(n)).toBeEnabled());
  });

  it('submits the chosen range and shows a pending confirmation', async () => {
    await openModal();
    await screen.findByRole('grid');
    const confirm = screen.getByRole('button', { name: 'Confirm reservation' });
    expect(confirm).toBeDisabled();

    await userEvent.click(day(7));
    expect(confirm).toBeEnabled();
    await userEvent.click(day(8));
    expect(screen.getByText(/to .* \(2 days\)/)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText(/Note for the inventory manager/), '  Fixing the gutters  ');
    await userEvent.click(confirm);

    expect(resApi.createReservation).toHaveBeenCalledWith({ toolId: 1, startDate: '2026-12-07', endDate: '2026-12-08', note: 'Fixing the gutters' });
    expect(await screen.findByRole('heading', { name: 'Reservation requested' })).toBeInTheDocument();
    expect(screen.getByText(/pending/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View my reservations' })).toHaveAttribute('href', '/dashboard');
  });

  it('books a single day when the same day is clicked twice (and omits an empty note)', async () => {
    await openModal();
    await screen.findByRole('grid');
    await userEvent.click(day(14));
    await userEvent.click(day(14));
    expect(screen.getByText(/\(1 day\)/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Confirm reservation' }));
    expect(resApi.createReservation).toHaveBeenCalledWith({ toolId: 1, startDate: '2026-12-14', endDate: '2026-12-14', note: undefined });
  });

  it('refuses a range across reserved days with an explanation', async () => {
    await openModal();
    await screen.findByRole('grid');
    await userEvent.click(day(8));
    await userEvent.click(day(14));
    expect(await screen.findByText(/includes days that are already reserved/)).toBeInTheDocument();
  });

  it('refuses a loan longer than the maximum', async () => {
    resApi.fetchAvailability.mockResolvedValue(makeAvailability({ blockedRanges: [] }));
    await openModal();
    await screen.findByRole('grid');
    await userEvent.click(day(6));
    await userEvent.click(day(19));
    expect(screen.getByText(/\(14 days\)/)).toBeInTheDocument(); // exactly the maximum is fine
    await userEvent.click(day(7));
    await userEvent.click(day(21)); // 15 days
    expect(await screen.findByText(/at most 14 days/)).toBeInTheDocument();
  });

  it('navigates months, but not before the current month', async () => {
    await openModal();
    await screen.findByRole('grid');
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('heading', { name: 'January 2027' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByRole('heading', { name: 'December 2026' })).toBeInTheDocument();
  });

  it('supports arrow-key movement between days', async () => {
    await openModal();
    await screen.findByRole('grid');
    day(7).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(day(8)).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(day(15)).toHaveFocus();
    day(9).focus();
    await userEvent.keyboard('{ArrowRight}'); // Dec 10 is reserved -> focus stays
    expect(day(9)).toHaveFocus();
  });

  it('disables every date and explains why when the tool is under maintenance', async () => {
    resApi.fetchAvailability.mockResolvedValue(makeAvailability({ maintenance: true, toolStatus: 'maintenance' }));
    await openModal();
    await screen.findByRole('grid');
    expect(screen.getByText(/under maintenance, so no dates can be reserved/)).toBeInTheDocument();
    expect(day(20)).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Confirm reservation' })).toBeDisabled();
  });

  it('shows a retryable error when availability cannot load', async () => {
    resApi.fetchAvailability.mockRejectedValueOnce(new ApiError('Boom', { status: 500 })).mockResolvedValue(makeAvailability());
    await openModal();
    expect(await screen.findByRole('alert')).toHaveTextContent('Boom');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('grid')).toBeInTheDocument();
  });

  it('handles a booking conflict: shows the message, refreshes the calendar and clears the selection', async () => {
    resApi.createReservation.mockRejectedValue(new ApiError('Those dates are no longer available for this tool', { status: 409 }));
    await openModal();
    await screen.findByRole('grid');
    await userEvent.click(day(7));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm reservation' }));
    expect(await screen.findByText('Those dates are no longer available for this tool')).toBeInTheDocument();
    await waitFor(() => expect(resApi.fetchAvailability).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('button', { name: 'Confirm reservation' })).toBeDisabled();
  });

  it('shows server field errors without closing the dialog', async () => {
    resApi.createReservation.mockRejectedValue(new ApiError('Validation failed', { status: 400, details: [{ field: 'note', message: 'Too long' }] }));
    await openModal();
    await screen.findByRole('grid');
    await userEvent.click(day(7));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm reservation' }));
    expect(await screen.findByText('Too long')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('closes with Escape, the close button, the Cancel button and a backdrop click', async () => {
    const reopen = async () => userEvent.click(screen.getByRole('button', { name: 'Reserve this tool' }));
    await openModal();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    await reopen();
    await userEvent.click(screen.getByRole('button', { name: 'Close booking dialog' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await reopen();
    await screen.findByRole('grid');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await reopen();
    await userEvent.click(screen.getByRole('dialog').parentElement);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps keyboard focus inside the dialog (Tab wraps)', async () => {
    const dialog = await openModal();
    await screen.findByRole('grid');
    expect(dialog).toHaveFocus();
    const buttons = within(dialog).getAllByRole('button').filter((b) => !b.disabled);
    buttons.at(-1).focus();
    await userEvent.tab();
    expect(buttons[0]).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(buttons.at(-1)).toHaveFocus();
  });
});

describe('weather warning badge (FPC-9)', () => {
  it('warns about rain on a selected day', async () => {
    await openModal();
    await screen.findByRole('grid');
    await userEvent.click(day(8));
    await userEvent.click(day(8));
    const warning = await screen.findByRole('alert');
    expect(warning).toHaveTextContent('Weather warning');
    expect(warning).toHaveTextContent(/rain, 85% chance of precipitation/);
  });

  it('warns about high wind', async () => {
    await openModal();
    await screen.findByRole('grid');
    await userEvent.click(day(9));
    await userEvent.click(day(9));
    expect(await screen.findByRole('alert')).toHaveTextContent(/winds up to 33 mph/);
  });

  it('lists every affected day in a multi-day booking and still allows booking', async () => {
    await openModal();
    await screen.findByRole('grid');
    await userEvent.click(day(7));
    await userEvent.click(day(9));
    const warning = await screen.findByRole('alert');
    expect(warning).toHaveTextContent(/Dec 8/);
    expect(warning).toHaveTextContent(/Dec 9/);
    expect(warning).not.toHaveTextContent(/Dec 7/);
    expect(screen.getByRole('button', { name: 'Confirm reservation' })).toBeEnabled();
  });

  it('shows a positive note for good weather', async () => {
    await openModal();
    await screen.findByRole('grid');
    await userEvent.click(day(7));
    await userEvent.click(day(7));
    expect(await screen.findByText(/Good weather expected/)).toBeInTheDocument();
    expect(screen.queryByText('Weather warning')).toBeNull();
  });

  it('explains when the dates are beyond the 7-day forecast', async () => {
    await openModal();
    await screen.findByRole('grid');
    await userEvent.click(day(20));
    await userEvent.click(day(20));
    expect(await screen.findByText(/No forecast yet for these dates/)).toBeInTheDocument();
  });

  it('degrades gracefully when the weather service fails (booking still possible)', async () => {
    weatherApi.fetchForecast.mockRejectedValue(new Error('offline'));
    await openModal();
    await screen.findByRole('grid');
    await userEvent.click(day(7));
    expect(await screen.findByText(/Weather is unavailable right now/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm reservation' })).toBeEnabled();
  });

  it('is skipped entirely for indoor tools', async () => {
    toolsApi.fetchTool.mockResolvedValue(makeTool({ weatherSensitive: false }));
    await openModal();
    await screen.findByRole('grid');
    await userEvent.click(day(8));
    expect(weatherApi.fetchForecast).not.toHaveBeenCalled();
    expect(screen.queryByText(/weather/i, { selector: '.wx' })).toBeNull();
  });
});
