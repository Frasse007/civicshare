/**
 * Decides whether the weather for a chosen booking window deserves a warning badge.
 * Pure and driven only by the normalized Open-Meteo forecast from utils/weather.js.
 */
export const THRESHOLDS = Object.freeze({ precipChance: 50, windMph: 25 });

// WMO codes that mean actual precipitation (drizzle, rain, snow, showers, thunderstorm).
const isPrecipCode = (code) => (code >= 51 && code <= 67) || (code >= 71 && code <= 77) || (code >= 80 && code <= 99);

function reasonsFor(day) {
  const reasons = [];
  if (day.precipChance >= THRESHOLDS.precipChance || isPrecipCode(day.code)) {
    reasons.push(`${day.label.toLowerCase()}${day.precipChance ? `, ${day.precipChance}% chance of precipitation` : ''}`);
  }
  if (day.wind >= THRESHOLDS.windMph) reasons.push(`winds up to ${day.wind} mph`);
  return reasons;
}

export function assessBookingWeather(forecast, startDate, endDate) {
  const last = endDate ?? startDate;
  if (!forecast || !startDate) return { status: 'unknown', issues: [], covered: 0, total: 0 };

  const days = forecast.filter((d) => d.date >= startDate && d.date <= last);
  const total = Math.round((Date.parse(`${last}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000) + 1;
  const issues = days
    .map((d) => ({ date: d.date, reasons: reasonsFor(d) }))
    .filter((i) => i.reasons.length > 0);

  if (issues.length > 0) return { status: 'warning', issues, covered: days.length, total };
  if (days.length === 0) return { status: 'unknown', issues, covered: 0, total };
  return { status: 'ok', issues, covered: days.length, total };
}
