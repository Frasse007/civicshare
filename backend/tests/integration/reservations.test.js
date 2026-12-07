import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import { app, freshDatabase, closeDatabase, loginAs, registerMember, day, insertReservation, toolIdByName } from '../helpers.js';
import { Reservation, Notification, Tool } from '../../src/models/index.js';
import { RULES } from '../../src/domain/reservationRules.js';

let ladderId; // "24 ft Fiberglass Extension Ladder" - available, outdoor
let drillId; // "Cordless Hammer Drill Set"
let washerId;
let maintenanceToolId; // Tile Wet Saw is seeded under maintenance

beforeAll(async () => {
  await freshDatabase();
  ladderId = await toolIdByName('Extension Ladder');
  drillId = await toolIdByName('Hammer Drill');
  washerId = await toolIdByName('Pressure Washer');
  maintenanceToolId = await toolIdByName('Tile Wet Saw');
});
afterAll(closeDatabase);

// Each test starts with no reservations so dates never collide between tests.
beforeEach(async () => {
  await Notification.destroy({ where: {} });
  await Reservation.destroy({ where: {} });
  await Tool.update({ status: 'available' }, { where: { id: [ladderId, drillId, washerId] } });
});

const book = (agent, over = {}) =>
  agent.post('/api/reservations').send({ toolId: ladderId, startDate: day(3), endDate: day(5), ...over });

describe('POST /api/reservations', () => {
  it('requires authentication', async () => {
    const res = await request(app).post('/api/reservations').send({ toolId: ladderId, startDate: day(3), endDate: day(5) });
    expect(res.status).toBe(401);
    expect(res.body.error.message).toMatch(/authentication/i);
  });

  it('creates a pending reservation linked to the signed-in user', async () => {
    const { agent, user } = await registerMember();
    const res = await book(agent, { note: 'Cleaning gutters' }).expect(201);
    expect(res.body.data).toMatchObject({
      status: 'pending',
      userId: user.id,
      toolId: ladderId,
      startDate: day(3),
      endDate: day(5),
      phase: 'upcoming',
      note: 'Cleaning gutters',
      tool: { name: expect.stringMatching(/Extension Ladder/) },
    });
    const stored = await Reservation.findByPk(res.body.data.id);
    expect(stored.userId).toBe(user.id);
  });

  it('ignores a client-supplied userId or status (cannot book as someone else or self-approve)', async () => {
    const { agent, user } = await registerMember();
    const other = await registerMember('Someone Else');
    const res = await book(agent, { userId: other.user.id, status: 'active' }).expect(201);
    expect(res.body.data.userId).toBe(user.id);
    expect(res.body.data.status).toBe('pending');
  });

  it('strips HTML from the note', async () => {
    const { agent } = await registerMember();
    const res = await book(agent, { note: '<script>alert(1)</script>Please hold' }).expect(201);
    expect(res.body.data.note).toBe('alert(1)Please hold');
  });

  it('sends the member a confirmation notification in the same transaction', async () => {
    const { agent, user } = await registerMember();
    await book(agent).expect(201);
    const notes = await Notification.findAll({ where: { userId: user.id } });
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ type: 'reservation.created' });
  });

  it.each([
    ['a start date in the past', { startDate: day(-1), endDate: day(2) }, 'startDate'],
    ['an end date before the start date', { startDate: day(5), endDate: day(3) }, 'endDate'],
    ['a loan longer than the maximum', { startDate: day(3), endDate: day(3 + RULES.MAX_DAYS) }, 'endDate'],
    ['a start date beyond the booking horizon', { startDate: day(RULES.MAX_ADVANCE_DAYS + 1), endDate: day(RULES.MAX_ADVANCE_DAYS + 2) }, 'startDate'],
    ['an impossible calendar date', { startDate: '2026-02-30', endDate: '2026-03-02' }, 'startDate'],
    ['a malformed date', { startDate: '12/25/2026', endDate: day(5) }, 'startDate'],
    ['a note over 300 characters', { note: 'x'.repeat(301) }, 'note'],
  ])('rejects %s with a field-level 400', async (_label, over, field) => {
    const { agent } = await registerMember();
    const res = await book(agent, over);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(res.body.error.details.map((d) => d.field)).toContain(field);
    expect(await Reservation.count()).toBe(0);
  });

  it('rejects a missing or non-numeric toolId with 400 and an unknown tool with 404', async () => {
    const { agent } = await registerMember();
    await book(agent, { toolId: 'abc' }).expect(400);
    await agent.post('/api/reservations').send({ startDate: day(3), endDate: day(4) }).expect(400);
    await book(agent, { toolId: 999999 }).expect(404);
  });

  it('accepts a booking that starts today and one of exactly the maximum length', async () => {
    const { agent } = await registerMember();
    await book(agent, { startDate: day(0), endDate: day(0) }).expect(201);
    await book(agent, { toolId: drillId, startDate: day(1), endDate: day(RULES.MAX_DAYS) }).expect(201);
  });

  it('refuses tools that are under maintenance', async () => {
    const { agent } = await registerMember();
    const res = await book(agent, { toolId: maintenanceToolId }).expect(409);
    expect(res.body.error.message).toMatch(/maintenance/i);
  });

  it('limits how many open reservations one member can hold', async () => {
    const { agent } = await registerMember();
    for (let i = 0; i < RULES.MAX_OPEN_PER_USER; i += 1) {
      await book(agent, { startDate: day(10 + i * 3), endDate: day(10 + i * 3) }).expect(201);
    }
    const res = await book(agent, { startDate: day(60), endDate: day(60) }).expect(409);
    expect(res.body.error.message).toMatch(/open reservations/);
  });
});

describe('overlap protection', () => {
  it.each([
    ['identical dates', day(3), day(5)],
    ['overlapping the start', day(1), day(3)],
    ['overlapping the end', day(5), day(7)],
    ['fully containing', day(1), day(9)],
    ['fully inside', day(4), day(4)],
  ])('rejects %s with 409 and says which dates are taken', async (_label, startDate, endDate) => {
    const first = await registerMember();
    const second = await registerMember();
    await book(first.agent).expect(201);
    const res = await book(second.agent, { startDate, endDate }).expect(409);
    expect(res.body.error.code).toBe('CONFLICT');
    expect(res.body.error.details[0].message).toContain(`${day(3)} to ${day(5)}`);
  });

  it('allows back-to-back bookings and bookings of other tools on the same dates', async () => {
    const a = await registerMember();
    const b = await registerMember();
    await book(a.agent).expect(201);
    await book(b.agent, { startDate: day(6), endDate: day(7) }).expect(201); // day after
    await book(b.agent, { startDate: day(1), endDate: day(2) }).expect(201); // day before
    await book(b.agent, { toolId: drillId }).expect(201); // other tool, same dates
  });

  it('frees the dates again when the reservation is cancelled', async () => {
    const a = await registerMember();
    const b = await registerMember();
    const created = await book(a.agent).expect(201);
    await book(b.agent).expect(409);
    await a.agent.patch(`/api/reservations/${created.body.data.id}/cancel`).expect(200);
    await book(b.agent).expect(201);
  });

  it('an overdue active loan keeps blocking the calendar until it is returned', async () => {
    const holder = await registerMember();
    const other = await registerMember();
    await insertReservation({ userId: holder.user.id, toolId: ladderId, startDate: day(-6), endDate: day(-2), status: 'active' });
    // The tool is still out, so even "today" is unavailable.
    await book(other.agent, { startDate: day(0), endDate: day(1) }).expect(409);
    await book(other.agent, { startDate: day(2), endDate: day(3) }).expect(201);
  });
});

describe('concurrency: the double-booking guarantee', () => {
  it('lets exactly one of many simultaneous overlapping requests win', async () => {
    const members = await Promise.all(Array.from({ length: 8 }, (_, i) => registerMember(`Racer ${i}`)));
    const results = await Promise.all(members.map(({ agent }) => book(agent, { startDate: day(20), endDate: day(22) })));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(7);
    expect(await Reservation.count({ where: { toolId: ladderId } })).toBe(1);
  });

  it('serialises partially overlapping races too (no pair of stored reservations may overlap)', async () => {
    const members = await Promise.all(Array.from({ length: 6 }, (_, i) => registerMember(`Staggered ${i}`)));
    const results = await Promise.all(
      members.map(({ agent }, i) => book(agent, { startDate: day(30 + i), endDate: day(32 + i) })),
    );
    expect(results.every((r) => [201, 409].includes(r.status))).toBe(true);
    const stored = await Reservation.findAll({ where: { toolId: ladderId }, order: [['startDate', 'ASC']] });
    expect(stored.length).toBeGreaterThanOrEqual(1);
    for (let i = 1; i < stored.length; i += 1) {
      expect(stored[i].startDate > stored[i - 1].endDate).toBe(true);
    }
  });

  it('does not make unrelated tools wait on each other: all non-conflicting bookings succeed', async () => {
    const members = await Promise.all(Array.from({ length: 3 }, (_, i) => registerMember(`Parallel ${i}`)));
    const toolIds = [ladderId, drillId, washerId];
    const results = await Promise.all(members.map(({ agent }, i) => book(agent, { toolId: toolIds[i], startDate: day(40), endDate: day(41) })));
    expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
  });
});

describe('GET /api/tools/:id/availability', () => {
  it('is public and lists blocked ranges without revealing who booked', async () => {
    const { agent } = await registerMember();
    await book(agent).expect(201);
    const res = await request(app).get(`/api/tools/${ladderId}/availability`).expect(200);
    expect(res.body.data.blockedRanges).toEqual([{ startDate: day(3), endDate: day(5) }]);
    expect(res.body.data.maintenance).toBe(false);
    expect(res.body.data.rules).toEqual({ maxDays: RULES.MAX_DAYS, maxAdvanceDays: RULES.MAX_ADVANCE_DAYS });
    expect(JSON.stringify(res.body)).not.toMatch(/userId|email|member/i);
  });

  it('ignores cancelled and returned reservations', async () => {
    const { user } = await registerMember();
    await insertReservation({ userId: user.id, toolId: ladderId, startDate: day(3), endDate: day(4), status: 'cancelled' });
    await insertReservation({ userId: user.id, toolId: ladderId, startDate: day(6), endDate: day(7), status: 'returned' });
    const res = await request(app).get(`/api/tools/${ladderId}/availability`).expect(200);
    expect(res.body.data.blockedRanges).toEqual([]);
  });

  it('clips ranges to the requested window', async () => {
    const { user } = await registerMember();
    await insertReservation({ userId: user.id, toolId: ladderId, startDate: day(3), endDate: day(10), status: 'pending' });
    const res = await request(app).get(`/api/tools/${ladderId}/availability?from=${day(5)}&to=${day(7)}`).expect(200);
    expect(res.body.data.blockedRanges).toEqual([{ startDate: day(5), endDate: day(7) }]);
  });

  it('flags tools under maintenance so the UI can disable every date', async () => {
    const res = await request(app).get(`/api/tools/${maintenanceToolId}/availability`).expect(200);
    expect(res.body.data).toMatchObject({ maintenance: true, toolStatus: 'maintenance' });
  });

  it('validates the query and the tool id', async () => {
    await request(app).get(`/api/tools/${ladderId}/availability?from=nope`).expect(400);
    await request(app).get(`/api/tools/${ladderId}/availability?from=${day(5)}&to=${day(1)}`).expect(400);
    await request(app).get(`/api/tools/${ladderId}/availability?from=${day(0)}&to=${day(400)}`).expect(400);
    await request(app).get('/api/tools/999999/availability').expect(404);
    await request(app).get('/api/tools/abc/availability').expect(400);
  });
});

describe('GET /api/reservations/mine (dashboard data)', () => {
  it('requires authentication', async () => {
    await request(app).get('/api/reservations/mine').expect(401);
  });

  it('buckets reservations into overdue, active, upcoming and past and only shows my own', async () => {
    const me = await registerMember();
    const other = await registerMember();
    await insertReservation({ userId: me.user.id, toolId: ladderId, startDate: day(-9), endDate: day(-3), status: 'active' });
    await insertReservation({ userId: me.user.id, toolId: drillId, startDate: day(-1), endDate: day(2), status: 'active' });
    await insertReservation({ userId: me.user.id, toolId: washerId, startDate: day(5), endDate: day(6), status: 'pending' });
    await insertReservation({ userId: me.user.id, toolId: washerId, startDate: day(-30), endDate: day(-28), status: 'returned' });
    await insertReservation({ userId: me.user.id, toolId: drillId, startDate: day(8), endDate: day(9), status: 'cancelled' });
    await insertReservation({ userId: other.user.id, toolId: drillId, startDate: day(12), endDate: day(13), status: 'pending' });

    const res = await me.agent.get('/api/reservations/mine').expect(200);
    expect(res.body.summary).toEqual({ overdue: 1, active: 1, upcoming: 1, past: 2 });
    expect(res.body.data).toHaveLength(5);

    const overdue = res.body.data.find((r) => r.phase === 'overdue');
    expect(overdue.daysOverdue).toBe(3);
    expect(overdue.returnInstructions).toMatch(/Overdue by 3 days.*Maple Street Garage/);
    const active = res.body.data.find((r) => r.phase === 'active');
    expect(active.returnInstructions).toMatch(/^Return by [A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2} to /);
    expect(active.returnInstructions).toContain(active.tool.pickupStation);
    expect(res.body.data.every((r) => r.userId === me.user.id)).toBe(true);
  });

  it('returns an empty dashboard for a brand-new member', async () => {
    const me = await registerMember();
    const res = await me.agent.get('/api/reservations/mine').expect(200);
    expect(res.body).toMatchObject({ data: [], summary: { overdue: 0, active: 0, upcoming: 0, past: 0 } });
  });
});

describe('PATCH /api/reservations/:id/cancel', () => {
  it('lets the owner cancel a pending reservation', async () => {
    const me = await registerMember();
    const { body } = await book(me.agent).expect(201);
    const res = await me.agent.patch(`/api/reservations/${body.data.id}/cancel`).expect(200);
    expect(res.body.data).toMatchObject({ status: 'cancelled', cancelReason: 'member', phase: 'past' });
  });

  it("hides other members' reservations (404, not 403) and leaves them untouched", async () => {
    const owner = await registerMember();
    const intruder = await registerMember();
    const { body } = await book(owner.agent).expect(201);
    await intruder.agent.patch(`/api/reservations/${body.data.id}/cancel`).expect(404);
    expect((await Reservation.findByPk(body.data.id)).status).toBe('pending');
  });

  it('lets an admin cancel anyone’s reservation and records why', async () => {
    const owner = await registerMember();
    const admin = await loginAs('admin');
    const { body } = await book(owner.agent).expect(201);
    const res = await admin.patch(`/api/reservations/${body.data.id}/cancel`).expect(200);
    expect(res.body.data.cancelReason).toBe('admin');
  });

  it('rejects cancelling twice, cancelling an active loan, and unknown ids', async () => {
    const me = await registerMember();
    const { body } = await book(me.agent).expect(201);
    await me.agent.patch(`/api/reservations/${body.data.id}/cancel`).expect(200);
    const again = await me.agent.patch(`/api/reservations/${body.data.id}/cancel`).expect(409);
    expect(again.body.error.message).toMatch(/cancelled/);

    const active = await insertReservation({ userId: me.user.id, toolId: drillId, startDate: day(0), endDate: day(2), status: 'active' });
    await me.agent.patch(`/api/reservations/${active.id}/cancel`).expect(409);
    await me.agent.patch('/api/reservations/999999/cancel').expect(404);
    await me.agent.patch('/api/reservations/abc/cancel').expect(400);
    await request(app).patch(`/api/reservations/${body.data.id}/cancel`).expect(401);
  });
});

describe('admin loan desk: pickup and return', () => {
  it('forbids members (403) and anonymous users (401)', async () => {
    const me = await registerMember();
    const { body } = await book(me.agent, { startDate: day(0), endDate: day(2) }).expect(201);
    await me.agent.post(`/api/reservations/${body.data.id}/pickup`).expect(403);
    await me.agent.post(`/api/reservations/${body.data.id}/return`).expect(403);
    await me.agent.get('/api/reservations').expect(403);
    await request(app).post(`/api/reservations/${body.data.id}/pickup`).expect(401);
  });

  it('walks a reservation through pickup and return and keeps the tool status in sync', async () => {
    const me = await registerMember();
    const admin = await loginAs('admin');
    const { body } = await book(me.agent, { startDate: day(0), endDate: day(2) }).expect(201);

    const picked = await admin.post(`/api/reservations/${body.data.id}/pickup`).expect(200);
    expect(picked.body.data).toMatchObject({ status: 'active', phase: 'active' });
    expect((await Tool.findByPk(ladderId)).status).toBe('borrowed');

    const returned = await admin.post(`/api/reservations/${body.data.id}/return`).expect(200);
    expect(returned.body.data.status).toBe('returned');
    expect((await Tool.findByPk(ladderId)).status).toBe('available');
    expect(await Notification.count({ where: { userId: me.user.id, type: 'reservation.returned' } })).toBe(1);
  });

  it('refuses pickup before the reservation starts, after it ended, and out of order', async () => {
    const me = await registerMember();
    const admin = await loginAs('admin');
    const future = await book(me.agent, { startDate: day(4), endDate: day(5) }).expect(201);
    const early = await admin.post(`/api/reservations/${future.body.data.id}/pickup`).expect(409);
    expect(early.body.error.message).toMatch(/Pickup opens on/);
    await admin.post(`/api/reservations/${future.body.data.id}/return`).expect(409);

    const stale = await insertReservation({ userId: me.user.id, toolId: drillId, startDate: day(-5), endDate: day(-3), status: 'pending' });
    const late = await admin.post(`/api/reservations/${stale.id}/pickup`).expect(409);
    expect(late.body.error.message).toMatch(/already ended/);
    await admin.post('/api/reservations/999999/pickup').expect(404);
  });

  it('does not free a tool that still has another loan out', async () => {
    const a = await registerMember();
    const b = await registerMember();
    const admin = await loginAs('admin');
    const first = await insertReservation({ userId: a.user.id, toolId: ladderId, startDate: day(-1), endDate: day(1), status: 'active' });
    await Tool.update({ status: 'borrowed' }, { where: { id: ladderId } });
    // Data corruption guard: a second active row for the same tool (should not normally exist).
    await insertReservation({ userId: b.user.id, toolId: ladderId, startDate: day(2), endDate: day(3), status: 'active' });
    await admin.post(`/api/reservations/${first.id}/return`).expect(200);
    expect((await Tool.findByPk(ladderId)).status).toBe('borrowed');
  });

  it('lists all reservations for admins with filters and paging', async () => {
    const me = await registerMember('Lister');
    const admin = await loginAs('admin');
    await book(me.agent).expect(201);
    await insertReservation({ userId: me.user.id, toolId: drillId, startDate: day(8), endDate: day(9), status: 'cancelled' });
    const all = await admin.get('/api/reservations').expect(200);
    expect(all.body.meta.total).toBe(2);
    expect(all.body.data[0].user).toMatchObject({ name: 'Lister' });
    const pending = await admin.get('/api/reservations?status=pending').expect(200);
    expect(pending.body.data).toHaveLength(1);
    const paged = await admin.get('/api/reservations?pageSize=1&page=2').expect(200);
    expect(paged.body.data).toHaveLength(1);
    expect(paged.body.meta.totalPages).toBe(2);
    await admin.get('/api/reservations?status=bogus').expect(400);
  });
});

describe('notifications API', () => {
  it('lists, marks one read and marks all read - for the owner only', async () => {
    const me = await registerMember();
    const other = await registerMember();
    await book(me.agent).expect(201);
    await book(me.agent, { toolId: drillId }).expect(201);

    const list = await me.agent.get('/api/notifications').expect(200);
    expect(list.body.meta.unread).toBe(2);
    expect(list.body.data).toHaveLength(2);

    const id = list.body.data[0].id;
    await other.agent.patch(`/api/notifications/${id}/read`).expect(404); // not theirs
    await me.agent.patch(`/api/notifications/${id}/read`).expect(200);
    expect((await me.agent.get('/api/notifications')).body.meta.unread).toBe(1);

    const all = await me.agent.post('/api/notifications/read-all').expect(200);
    expect(all.body.data.updated).toBe(1);
    expect((await me.agent.get('/api/notifications')).body.meta.unread).toBe(0);
    await request(app).get('/api/notifications').expect(401);
    await me.agent.patch('/api/notifications/abc/read').expect(400);
  });
});
