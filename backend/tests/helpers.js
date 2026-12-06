import request from 'supertest';
import { createApp } from '../src/app.js';
import { resetAndSeed, demoUsers } from '../src/seeds/seed.js';
import { sequelize } from '../src/models/index.js';

export const app = createApp({ authRateLimitMax: 1000 });

export async function freshDatabase() {
  await resetAndSeed();
}

export async function closeDatabase() {
  await sequelize.close();
}

// Logs in as a seeded demo user and returns a supertest agent that keeps the cookie.
export async function loginAs(role) {
  const creds = demoUsers.find((u) => u.role === role);
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email: creds.email, password: creds.password }).expect(200);
  return agent;
}


// Reservation test helpers
import { env } from '../src/config/env.js';
import { todayIn, addDays } from '../src/utils/dates.js';
import { Reservation, Tool } from '../src/models/index.js';

let userCounter = 0;

// Registers a fresh member through the real API and returns { agent, user } (agent keeps the cookie).
export async function registerMember(name = 'Test Member') {
  userCounter += 1;
  const agent = request.agent(app);
  const res = await agent
    .post('/api/auth/register')
    .send({ name, email: `member${Date.now()}${userCounter}@example.com`, password: 'Password123' })
    .expect(201);
  return { agent, user: res.body.user };
}

// Today in the community time zone plus an offset, as YYYY-MM-DD. Keeps tests valid on any day they run.
export const day = (offset = 0) => addDays(todayIn(env.APP_TIMEZONE), offset);

// Inserts a reservation directly (bypasses booking rules) to build past/overdue scenarios.
export const insertReservation = (attrs) => Reservation.create(attrs);

export const toolIdByName = async (fragment) => (await Tool.findOne({ where: { name: { [Op.iLike]: `%${fragment}%` } } })).id;
import { Op } from 'sequelize';
