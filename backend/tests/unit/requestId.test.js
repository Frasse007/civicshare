import { describe, it, expect, vi } from 'vitest';
import { requestId } from '../../src/middleware/requestId.js';

const run = (inbound) => {
  const req = { get: () => inbound };
  const res = { setHeader: vi.fn() };
  const next = vi.fn();
  requestId(req, res, next);
  return { req, res, next };
};

describe('requestId middleware', () => {
  it('generates an id, exposes it on req and echoes it in X-Request-Id', () => {
    const { req, res, next } = run(undefined);
    expect(req.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.setHeader).toHaveBeenCalledWith('X-Request-Id', req.id);
    expect(next).toHaveBeenCalledOnce();
  });
  it('keeps a well-formed inbound id so traces span services', () => {
    expect(run('trace-12345678').req.id).toBe('trace-12345678');
  });
  it.each(['short', 'has spaces in it!!', 'x'.repeat(100), '<script>alert(1)</script>'])('replaces a malformed inbound id (%s)', (bad) => {
    expect(run(bad).req.id).not.toBe(bad);
  });
});
