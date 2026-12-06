import { request } from './client.js';

const qs = (params) => {
  const p = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v !== undefined && v !== null && v !== '' && p.set(k, String(v)));
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const fetchAvailability = (toolId, range = {}, signal) =>
  request(`/tools/${toolId}/availability${qs(range)}`, { signal }).then((r) => r.data);

export const createReservation = (body) => request('/reservations', { method: 'POST', body }).then((r) => r.data);
export const fetchMyReservations = (signal) => request('/reservations/mine', { signal });
export const cancelReservation = (id) => request(`/reservations/${id}/cancel`, { method: 'PATCH' }).then((r) => r.data);

// Admin loan desk
export const fetchAllReservations = (params, signal) => request(`/reservations${qs(params)}`, { signal });
export const pickupReservation = (id) => request(`/reservations/${id}/pickup`, { method: 'POST' }).then((r) => r.data);
export const returnReservation = (id) => request(`/reservations/${id}/return`, { method: 'POST' }).then((r) => r.data);

// Notifications
export const fetchNotifications = (signal) => request('/notifications', { signal });
export const markNotificationRead = (id) => request(`/notifications/${id}/read`, { method: 'PATCH' }).then((r) => r.data);
export const markAllNotificationsRead = () => request('/notifications/read-all', { method: 'POST' }).then((r) => r.data);
