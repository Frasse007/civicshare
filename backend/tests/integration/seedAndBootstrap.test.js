import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import { freshDatabase, closeDatabase, loginAs } from '../helpers.js';
import { Reservation, Tool, Notification, sequelize } from '../../src/models/index.js';
import { seedDemoReservations } from '../../src/seeds/demoReservations.js';
import { ensureSchema, ensureSchemaMiddleware, resetBootstrapForTests } from '../../src/config/bootstrap.js';
import { createApp } from '../../src/app.js';

beforeAll(freshDatabase);
afterAll(closeDatabase);

describe('seedDemoReservations', () => {
  it('creates one reservation in each dashboard state and is idempotent', async () => {
    expect(await Reservation.count()).toBe(0); // seedDatabase alone must stay clean for tests
    expect(await seedDemoReservations()).toEqual({ reservations: 5 });
    expect(await seedDemoReservations()).toEqual({ reservations: 0 });

    const member = await loginAs('member');
    const { body } = await member.get('/api/reservations/mine').expect(200);
    expect(body.summary).toEqual({ overdue: 1, active: 1, upcoming: 1, past: 2 });
    expect(body.data.find((r) => r.phase === 'overdue').returnInstructions).toMatch(/Overdue by 3 days/);
    expect((await Tool.findOne({ where: { name: 'Cordless Hammer Drill Set' } })).status).toBe('borrowed');
    expect(await Notification.count()).toBe(1);
  });
});

describe('ensureSchema (serverless bootstrap)', () => {
  it('runs sync once for concurrent callers and retries after a failure', async () => {
    resetBootstrapForTests();
    const spy = vi.spyOn(sequelize, 'sync').mockResolvedValue(sequelize);
    await Promise.all([ensureSchema(), ensureSchema(), ensureSchema()]);
    await ensureSchema();
    expect(spy).toHaveBeenCalledTimes(1);

    resetBootstrapForTests();
    spy.mockReset();
    spy.mockRejectedValueOnce(new Error('db asleep')).mockResolvedValue(sequelize);
    await expect(ensureSchema()).rejects.toThrow('db asleep');
    await expect(ensureSchema()).resolves.toBeDefined();
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
    resetBootstrapForTests();
  });

  it('middleware passes errors to Express so the client gets the standard 500 body', async () => {
    resetBootstrapForTests();
    const spy = vi.spyOn(sequelize, 'sync').mockRejectedValue(new Error('no connection'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await request(createApp({ bootstrap: ensureSchemaMiddleware })).get('/api/tools');
    expect(res.status).toBe(500);
    expect(res.body.error).toMatchObject({ code: 'INTERNAL_ERROR', message: 'Internal server error' });
    spy.mockRestore();
    log.mockRestore();
    resetBootstrapForTests();
  });

  it('leaves /api/health independent of the database', async () => {
    resetBootstrapForTests();
    const spy = vi.spyOn(sequelize, 'sync').mockRejectedValue(new Error('down'));
    await request(createApp({ bootstrap: ensureSchemaMiddleware })).get('/api/health').expect(200);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
