import { sequelize } from '../models/index.js';
import { env } from './env.js';

let pending = null;

export function ensureSchema() {
  if (!pending) {
    pending = sequelize.sync().catch((err) => {
      pending = null;
      throw err;
    });
  }
  return pending;
}

// Express middleware wrapper. A no-op when DB_SYNC=false.
export function ensureSchemaMiddleware(req, _res, next) {
  if (!env.DB_SYNC) return next();
  return ensureSchema().then(() => next(), next);
}

export function resetBootstrapForTests() {
  pending = null;
}
