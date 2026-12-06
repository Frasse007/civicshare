import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import { app, freshDatabase, closeDatabase, loginAs, day } from '../helpers.js';
import { Reservation, Notification, Tool } from '../../src/models/index.js';

beforeAll(freshDatabase);
afterAll(closeDatabase);

const errorShape = {
  error: { code: expect.any(String), message: expect.any(String), requestId: expect.stringMatching(/^[\w-]{8,64}$/) },
};

describe('E2E: sign up, find a tool, book it, borrow it, return it', () => {
  const member = request.agent(app);
  const email = `journey${Date.now()}@example.com`;
  let tool;
  let reservationId;

  it('1. anonymous visitors can browse but cannot book', async () => {
    const list = await request(app).get('/api/tools?pageSize=50').expect(200);
    expect(list.body.data.length).toBeGreaterThan(5);
    const refused = await request(app).post('/api/reservations').send({ toolId: list.body.data[0].id, startDate: day(5), endDate: day(6) });
    expect(refused.status).toBe(401);
    expect(refused.body).toMatchObject(errorShape);
    expect(refused.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('2. a new member registers, logs out, is locked out, and logs back in', async () => {
    const registered = await member.post('/api/auth/register').send({ name: 'Jordan Journey', email, password: 'Password123' }).expect(201);
    expect(registered.body.user).toMatchObject({ email, role: 'member' });
    expect(registered.body.user).not.toHaveProperty('passwordHash');
    expect((await member.get('/api/auth/me')).body.user.email).toBe(email);

    await member.post('/api/auth/logout').expect(204);
    await member.get('/api/auth/me').expect(401);
    await member.get('/api/reservations/mine').expect(401);

    await member.post('/api/auth/login').send({ email, password: 'Password123' }).expect(200);
    await member.get('/api/reservations/mine').expect(200);
  });

  it('3. inventory lookup: search and filter, then open the tool', async () => {
    const found = await request(app).get('/api/tools?search=ladder&category=Ladders&status=available').expect(200);
    expect(found.body.data.length).toBeGreaterThan(0);
    expect(found.body.data.every((t) => /ladder/i.test(t.name) && t.category === 'Ladders' && t.status === 'available')).toBe(true);
    tool = found.body.data.find((t) => /Extension/.test(t.name));
    const detail = await request(app).get(`/api/tools/${tool.id}`).expect(200);
    expect(detail.body.data).toMatchObject({ id: tool.id, name: tool.name, pickupStation: expect.any(String) });
    expect(detail.body.data.safetyGear.length).toBeGreaterThan(0);
  });

  it('4. the calendar shows the tool is free, then the member books it', async () => {
    const before = await request(app).get(`/api/tools/${tool.id}/availability`).expect(200);
    expect(before.body.data.blockedRanges).toEqual([]);

    const booked = await member.post('/api/reservations').send({ toolId: tool.id, startDate: day(0), endDate: day(2), note: 'Roof repair' }).expect(201);
    reservationId = booked.body.data.id;
    expect(booked.body.data).toMatchObject({ status: 'pending', toolId: tool.id, startDate: day(0), endDate: day(2) });
    expect(['upcoming', 'active']).toContain(booked.body.data.phase); // starts today, still awaiting pickup

    const after = await request(app).get(`/api/tools/${tool.id}/availability`).expect(200);
    expect(after.body.data.blockedRanges).toEqual([{ startDate: day(0), endDate: day(2) }]);
  });

  it('5. the dashboard and notifications reflect the booking', async () => {
    const mine = await member.get('/api/reservations/mine').expect(200);
    expect(mine.body.data).toHaveLength(1);
    expect(mine.body.data[0]).toMatchObject({ id: reservationId, status: 'pending' });
    const notes = await member.get('/api/notifications').expect(200);
    expect(notes.body.meta.unread).toBe(1);
    expect(notes.body.data[0].type).toBe('reservation.created');
  });

  it('6. a second member cannot take the same dates (409 with the taken range)', async () => {
    const other = request.agent(app);
    await other.post('/api/auth/register').send({ name: 'Second Person', email: `second${Date.now()}@example.com`, password: 'Password123' }).expect(201);
    const clash = await other.post('/api/reservations').send({ toolId: tool.id, startDate: day(1), endDate: day(3) });
    expect(clash.status).toBe(409);
    expect(clash.body).toMatchObject(errorShape);
    expect(clash.body.error.code).toBe('CONFLICT');
    expect(clash.body.error.details[0].message).toContain(`${day(0)} to ${day(2)}`);
  });

  it('7. the admin checks the tool out and back in; the member sees it move to Past', async () => {
    const admin = await loginAs('admin');
    const pending = await admin.get('/api/reservations?status=pending').expect(200);
    expect(pending.body.data.map((r) => r.id)).toContain(reservationId);

    await admin.post(`/api/reservations/${reservationId}/pickup`).expect(200);
    expect((await request(app).get(`/api/tools/${tool.id}`)).body.data.status).toBe('borrowed');
    expect((await member.get('/api/reservations/mine')).body.data[0].phase).toBe('active');

    await admin.post(`/api/reservations/${reservationId}/return`).expect(200);
    expect((await request(app).get(`/api/tools/${tool.id}`)).body.data.status).toBe('available');
    const final = await member.get('/api/reservations/mine').expect(200);
    expect(final.body.data[0]).toMatchObject({ status: 'returned', phase: 'past' });
    expect(final.body.summary).toEqual({ overdue: 0, active: 0, upcoming: 0, past: 1 });
    expect((await member.get('/api/notifications')).body.data.map((n) => n.type)).toEqual(expect.arrayContaining(['reservation.created', 'reservation.returned']));
  });
});

describe('E2E: failed transactions return standardized JSON errors', () => {
  it('malformed input -> 400 VALIDATION_FAILED with field details and a request id', async () => {
    const agent = await loginAs('member');
    const res = await agent.post('/api/reservations').send({ toolId: 'abc', startDate: 'tomorrow', endDate: '' });
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toMatch(/json/);
    expect(res.body).toMatchObject(errorShape);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(res.body.error.details.map((d) => d.field).sort()).toEqual(expect.arrayContaining(['endDate', 'startDate', 'toolId']));
    expect(res.headers['x-request-id']).toBe(res.body.error.requestId);
  });

  it('broken JSON -> 400 JSON, never an HTML error page', async () => {
    const agent = await loginAs('member');
    const res = await agent.post('/api/reservations').set('Content-Type', 'application/json').send('{"toolId": ');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject(errorShape);
  });

  it('unknown route -> 404 JSON', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject(errorShape);
  });

  it('database failure mid-booking -> 500 JSON with no internals, and the transaction rolls back', async () => {
    const agent = await loginAs('member');
    const tools = await request(app).get('/api/tools?search=Hammer Drill').expect(200);
    const toolId = tools.body.data[0].id;
    const notesBefore = await Notification.count();
    const rowsBefore = await Reservation.count();

    // Fail after the notification was written inside the same transaction would be ideal; here we fail the
    // insert itself and prove nothing is left behind.
    const boom = vi.spyOn(Reservation, 'create').mockRejectedValueOnce(new Error('connection to 10.0.0.5:5432 lost (password=hunter2)'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await agent.post('/api/reservations').send({ toolId, startDate: day(8), endDate: day(9) });
    boom.mockRestore();

    expect(res.status).toBe(500);
    expect(res.body).toMatchObject(errorShape);
    expect(res.body.error).toMatchObject({ code: 'INTERNAL_ERROR', message: 'Internal server error' });
    expect(JSON.stringify(res.body)).not.toMatch(/10\.0\.0\.5|hunter2|password|stack/i);
    expect(log.mock.calls[0][0]).toContain(res.body.error.requestId); // operators can find it in the logs
    log.mockRestore();

    expect(await Reservation.count()).toBe(rowsBefore);
    expect(await Notification.count()).toBe(notesBefore);
    expect((await Tool.findByPk(toolId)).status).toBe('available');

    // The system is healthy afterwards: the same request now succeeds.
    await agent.post('/api/reservations').send({ toolId, startDate: day(8), endDate: day(9) }).expect(201);
  });

  it('a failing notification subscriber rolls back the whole booking (all-or-nothing)', async () => {
    const agent = await loginAs('member');
    const tools = await request(app).get('/api/tools?search=Pressure Washer').expect(200);
    const toolId = tools.body.data[0].id;
    const rowsBefore = await Reservation.count();
    const notes = await import('../../src/models/index.js');
    const boom = vi.spyOn(notes.Notification, 'create').mockRejectedValueOnce(new Error('notifications table locked'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await agent.post('/api/reservations').send({ toolId, startDate: day(12), endDate: day(13) });
    boom.mockRestore();
    log.mockRestore();
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(await Reservation.count()).toBe(rowsBefore); // the reservation insert was rolled back too
  });
});
