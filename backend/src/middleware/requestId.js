import { randomUUID } from 'node:crypto';

// Tags every request with an id (honouring a sane inbound X-Request-Id) and echoes it back for tracing.
export function requestId(req, res, next) {
  const inbound = req.get('x-request-id');
  req.id = inbound && /^[\w-]{8,64}$/.test(inbound) ? inbound : randomUUID();
  res.setHeader('X-Request-Id', req.id);
  next();
}
