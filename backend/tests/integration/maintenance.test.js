import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import { app, freshDatabase, closeDatabase, loginAs, registerMember, day, insertReservation, toolIdByName } from '../helpers.js';
import { Reservation, Notification, Tool } from '../../src/models/index.js';
import { EventBus, EVENTS } from '../../src/events/eventBus.js';
import { updateToolStatus } from '../../src/services/tool.service.js';

let ladderId;
let drillId;
let admin;

beforeAll(async () => {
  await freshDatabase();
  ladderId = await toolIdByName('Extension Ladder');
  drillId = await toolIdByName('Hammer Drill');
  admin = await loginAs('admin');
});
afterAll(closeDatabase);

beforeEach(async () => {
  await Notification.destroy({ where: {} });
  await Reservation.destroy({ where: {} });
  await Tool.update({ status: 'available' }, { where: { id: [ladderId, drillId] } });
});

const setStatus = (id, status) => admin.patch(`/api/tools/${id}/status`).send({ status });

describe('PATCH /api/tools/:id/status (FPC-6)', () => {
  it.each(['available', 'borrowed', 'maintenance'])('lets an admin set %s', async (status) => {
    const res = await setStatus(ladderId, status).expect(200);
    expect(res.body.data.status).toBe(status);
    expect(res.body.meta.cancelledReservations).toBe(0);
  });

  it('cancels future pending reservations when a tool goes under maintenance and notifies each borrower', async () => {
    const a = await registerMember('Ann');
    const b = await registerMember('Ben');
    const r1 = await insertReservation({ userId: a.user.id, toolId: ladderId, startDate: day(3), endDate: day(4), status: 'pending' });
    const r2 = await insertReservation({ userId: b.user.id, toolId: ladderId, startDate: day(10), endDate: day(12), status: 'pending' });

    const res = await setStatus(ladderId, 'maintenance').expect(200);
    expect(res.body.meta.cancelledReservations).toBe(2);

    for (const id of [r1.id, r2.id]) {
      const row = await Reservation.findByPk(id);
      expect(row).toMatchObject({ status: 'cancelled', cancelReason: 'tool_maintenance' });
      expect(row.cancelledAt).toBeInstanceOf(Date);
    }
    const note = await a.agent.get('/api/notifications').expect(200);
    const cancelled = note.body.data.find((n) => n.type === 'reservation.cancelled');
    expect(cancelled.message).toMatch(/under maintenance/);
    expect(cancelled.message).toContain(day(3));
    expect((await b.agent.get('/api/notifications')).body.data.some((n) => n.type === 'reservation.cancelled')).toBe(true);
  });

  it('leaves other tools, other statuses and ended reservations alone', async () => {
    const a = await registerMember();
    const otherTool = await insertReservation({ userId: a.user.id, toolId: drillId, startDate: day(3), endDate: day(4), status: 'pending' });
    const active = await insertReservation({ userId: a.user.id, toolId: ladderId, startDate: day(-2), endDate: day(1), status: 'active' });
    const returned = await insertReservation({ userId: a.user.id, toolId: ladderId, startDate: day(-20), endDate: day(-18), status: 'returned' });
    const stale = await insertReservation({ userId: a.user.id, toolId: ladderId, startDate: day(-9), endDate: day(-7), status: 'pending' });
    const startsToday = await insertReservation({ userId: a.user.id, toolId: ladderId, startDate: day(0), endDate: day(2), status: 'pending' });

    const res = await setStatus(ladderId, 'maintenance').expect(200);
    expect(res.body.meta.cancelledReservations).toBe(1);

    const statusOf = async (r) => (await Reservation.findByPk(r.id)).status;
    expect(await statusOf(otherTool)).toBe('pending');
    expect(await statusOf(active)).toBe('active'); // tool is with the borrower
    expect(await statusOf(returned)).toBe('returned');
    expect(await statusOf(stale)).toBe('pending');
    expect(await statusOf(startsToday)).toBe('cancelled');
  });

  it('does nothing when the status does not actually change (no duplicate notifications)', async () => {
    const a = await registerMember();
    await insertReservation({ userId: a.user.id, toolId: ladderId, startDate: day(3), endDate: day(4), status: 'pending' });
    await setStatus(ladderId, 'maintenance').expect(200);
    const again = await setStatus(ladderId, 'maintenance').expect(200);
    expect(again.body.meta.cancelledReservations).toBe(0);
    expect(await Notification.count({ where: { userId: a.user.id, type: 'reservation.cancelled' } })).toBe(1);
  });

  it('does not cancel anything when moving to In use or back to Available', async () => {
    const a = await registerMember();
    const r = await insertReservation({ userId: a.user.id, toolId: ladderId, startDate: day(3), endDate: day(4), status: 'pending' });
    await setStatus(ladderId, 'borrowed').expect(200);
    await setStatus(ladderId, 'available').expect(200);
    expect((await Reservation.findByPk(r.id)).status).toBe('pending');
  });

  it('blocks new bookings while in maintenance and allows them again afterwards', async () => {
    const a = await registerMember();
    await setStatus(ladderId, 'maintenance').expect(200);
    await a.agent.post('/api/reservations').send({ toolId: ladderId, startDate: day(3), endDate: day(4) }).expect(409);
    await setStatus(ladderId, 'available').expect(200);
    await a.agent.post('/api/reservations').send({ toolId: ladderId, startDate: day(3), endDate: day(4) }).expect(201);
  });

  it('still enforces auth, role and validation', async () => {
    const m = await registerMember();
    await request(app).patch(`/api/tools/${ladderId}/status`).send({ status: 'available' }).expect(401);
    await m.agent.patch(`/api/tools/${ladderId}/status`).send({ status: 'available' }).expect(403);
    await setStatus(ladderId, 'exploded').expect(400);
    await setStatus(999999, 'available').expect(404);
  });
});

describe('updateToolStatus transaction safety', () => {
  it('rolls the status change back if a subscriber fails', async () => {
    const bus = new EventBus();
    bus.on(EVENTS.TOOL_STATUS_CHANGED, () => { throw new Error('notification service down'); });
    await expect(updateToolStatus(ladderId, 'maintenance', { bus })).rejects.toThrow('notification service down');
    expect((await Tool.findByPk(ladderId)).status).toBe('available');
  });

  it('rolls cancelled reservations back too, so a tool is never half-moved', async () => {
    const a = await registerMember();
    const r = await insertReservation({ userId: a.user.id, toolId: ladderId, startDate: day(3), endDate: day(4), status: 'pending' });
    const bus = new EventBus();
    const first = vi.fn(async ({ transaction }) => {
      await Reservation.update({ status: 'cancelled' }, { where: { id: r.id }, transaction });
    });
    bus.on(EVENTS.TOOL_STATUS_CHANGED, first);
    bus.on(EVENTS.TOOL_STATUS_CHANGED, () => { throw new Error('second handler fails'); });
    await expect(updateToolStatus(ladderId, 'maintenance', { bus })).rejects.toThrow('second handler fails');
    expect(first).toHaveBeenCalledOnce();
    expect((await Reservation.findByPk(r.id)).status).toBe('pending');
    expect((await Tool.findByPk(ladderId)).status).toBe('available');
  });
});
