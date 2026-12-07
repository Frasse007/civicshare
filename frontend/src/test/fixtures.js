export const makeTool = (over = {}) => ({
  id: 1, name: 'Test Ladder', description: 'A sturdy ladder for tests.', category: 'Ladders', condition: 'Good',
  safetyRating: 4, status: 'available', emoji: '🪜', pickupStation: 'Maple Street Garage', latitude: 41.88, longitude: -87.62,
  safetyGuidelines: ['Keep three points of contact.', 'Never stand on the top rung.'], safetyGear: ['Gloves', 'Boots'], weatherSensitive: false,
  ...over,
});

export const makeListResponse = (tools = [makeTool()], meta = {}) => ({
  data: tools,
  meta: { total: tools.length, page: 1, pageSize: 12, totalPages: 1, ...meta },
  filters: { categories: ['Ladders', 'Cleaning'], conditions: ['Good', 'Fair'], statuses: ['available', 'borrowed', 'maintenance'] },
});

export const member = { id: 2, name: 'Maya Member', email: 'maya@example.com', role: 'member' };
export const admin = { id: 1, name: 'Ada Admin', email: 'ada@example.com', role: 'admin' };

export const makeAvailability = (over = {}) => ({
  toolId: 1, toolStatus: 'available', maintenance: false, today: '2026-12-06', from: '2026-12-06', to: '2027-03-06',
  rules: { maxDays: 14, maxAdvanceDays: 180 }, blockedRanges: [{ startDate: '2026-12-10', endDate: '2026-12-12' }], ...over,
});

export const makeReservation = (over = {}) => ({
  id: 1, toolId: 1, userId: 2, startDate: '2026-12-08', endDate: '2026-12-09', status: 'pending', note: null, cancelReason: null,
  phase: 'upcoming', daysUntilStart: 2, daysUntilDue: 3,
  tool: { id: 1, name: 'Test Ladder', emoji: '🪜', pickupStation: 'Maple Street Garage', status: 'available' }, ...over,
});

export const makeForecastDay = (date, over = {}) => ({
  date, code: 0, label: 'Clear sky', icon: '☀️', max: 70, min: 50, precipChance: 0, wind: 5, ...over,
});
