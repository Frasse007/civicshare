import { Sequelize } from 'sequelize';
import pg from 'pg';
import { env } from './env.js';

const connectionString = 
  env?.DATABASE_URL || 
  process.env.DATABASE_URL || 
  process.env.DATABASE_URL_POOLED || 
  process.env.DATABASE_URL_UNPOOLED;

if (!connectionString || typeof connectionString !== 'string') {
  throw new Error(`CRITICAL DATABASE ERROR: Connection string is missing or invalid! Received: ${connectionString}`);
}

// Automatically detect if running locally vs production (Neon)
const url = new URL(connectionString);
const host = url.hostname;
const isLocal = host === 'localhost' || host === '127.0.0.1' || host === 'db';

const rawSsl = process.env.DATABASE_SSL ?? env?.DATABASE_SSL;
const useSsl =
  typeof rawSsl === 'boolean'
    ? rawSsl
    : typeof rawSsl === 'string' && rawSsl.trim() !== ''
      ? rawSsl.trim().toLowerCase() === 'true'
      : !isLocal;

export const sequelize = new Sequelize(connectionString, {
  dialect: 'postgres',
  dialectModule: pg,
  logging: false,
  pool: { max: 5, min: 0, acquire: 30000, idle: 10000 },
  dialectOptions: useSsl
    ? { ssl: { require: true, rejectUnauthorized: false } }
    : {},
});