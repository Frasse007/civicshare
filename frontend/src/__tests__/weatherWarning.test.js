import { describe, it, expect } from 'vitest';
import { assessBookingWeather, THRESHOLDS } from '../utils/weatherWarning.js';

const day = (date, over = {}) => ({ date, code: 0, label: 'Clear sky', precipChance: 0, wind: 5, max: 70, min: 50, ...over });
const forecast = [
  day('2026-12-06'),
  day('2026-12-07', { code: 63, label: 'Rain', precipChance: 80 }),
  day('2026-12-08', { wind: 31 }),
  day('2026-12-09', { precipChance: THRESHOLDS.precipChance - 1 }),
  day('2026-12-10', { precipChance: THRESHOLDS.precipChance }),
  day('2026-12-11', { wind: THRESHOLDS.windMph }),
  day('2026-12-12', { wind: THRESHOLDS.windMph - 1 }),
];

describe('assessBookingWeather', () => {
  it('is ok when every chosen day is calm and covered', () => {
    expect(assessBookingWeather(forecast, '2026-12-06', '2026-12-06')).toMatchObject({ status: 'ok', covered: 1, total: 1 });
    expect(assessBookingWeather(forecast, '2026-12-12', '2026-12-12').status).toBe('ok');
  });
  it('warns about rain with the chance and label', () => {
    const r = assessBookingWeather(forecast, '2026-12-06', '2026-12-07');
    expect(r.status).toBe('warning');
    expect(r.issues).toEqual([{ date: '2026-12-07', reasons: ['rain, 80% chance of precipitation'] }]);
  });
  it('warns about high wind', () => {
    const r = assessBookingWeather(forecast, '2026-12-08', '2026-12-08');
    expect(r.issues[0].reasons).toEqual(['winds up to 31 mph']);
  });
  it('treats the thresholds as inclusive and one below as fine', () => {
    expect(assessBookingWeather(forecast, '2026-12-09', '2026-12-09').status).toBe('ok');
    expect(assessBookingWeather(forecast, '2026-12-10', '2026-12-10').status).toBe('warning');
    expect(assessBookingWeather(forecast, '2026-12-11', '2026-12-11').status).toBe('warning');
  });
  it('reports both reasons when a day is wet and windy', () => {
    const f = [day('2026-12-06', { code: 95, label: 'Thunderstorm', precipChance: 90, wind: 40 })];
    expect(assessBookingWeather(f, '2026-12-06').issues[0].reasons).toHaveLength(2);
  });
  it('flags precipitation codes even when the chance field is low or zero', () => {
    const f = [day('2026-12-06', { code: 73, label: 'Snow', precipChance: 0 })];
    expect(assessBookingWeather(f, '2026-12-06').issues[0].reasons).toEqual(['snow']);
  });
  it('does not treat fog or overcast as precipitation', () => {
    const f = [day('2026-12-06', { code: 45, label: 'Fog' }), day('2026-12-07', { code: 3, label: 'Overcast' })];
    expect(assessBookingWeather(f, '2026-12-06', '2026-12-07').status).toBe('ok');
  });
  it('only looks at days inside the booking window, and still warns when part of it is beyond the forecast', () => {
    const r = assessBookingWeather(forecast, '2026-12-11', '2026-12-20');
    expect(r).toMatchObject({ status: 'warning', covered: 2, total: 10 });
  });
  it('is unknown when the forecast is missing or the window is beyond it', () => {
    expect(assessBookingWeather(null, '2026-12-06', '2026-12-07').status).toBe('unknown');
    expect(assessBookingWeather(forecast, '2027-01-20', '2027-01-22')).toMatchObject({ status: 'unknown', covered: 0, total: 3 });
    expect(assessBookingWeather(forecast, null, null).status).toBe('unknown');
  });
  it('treats a missing end date as a one-day window', () => {
    expect(assessBookingWeather(forecast, '2026-12-07', null)).toMatchObject({ status: 'warning', total: 1 });
  });
});
