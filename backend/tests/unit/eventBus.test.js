import { describe, it, expect, vi } from 'vitest';
import { EventBus, EVENTS } from '../../src/events/eventBus.js';

describe('EventBus (Observer)', () => {
  it('delivers the payload to every subscriber, in registration order', async () => {
    const bus = new EventBus();
    const calls = [];
    bus.on('x', async (p) => { await Promise.resolve(); calls.push(['first', p.n]); });
    bus.on('x', (p) => calls.push(['second', p.n]));
    await bus.emit('x', { n: 1 });
    expect(calls).toEqual([['first', 1], ['second', 1]]);
  });

  it('waits for async handlers before emit resolves (side effects are done when it returns)', async () => {
    const bus = new EventBus();
    let done = false;
    bus.on('x', async () => { await new Promise((r) => setTimeout(r, 10)); done = true; });
    await bus.emit('x', {});
    expect(done).toBe(true);
  });

  it('emitting an event nobody subscribed to is a no-op', async () => {
    await expect(new EventBus().emit('nobody', {})).resolves.toBeUndefined();
  });

  it('propagates handler errors and stops later handlers (so the caller can roll back)', async () => {
    const bus = new EventBus();
    const later = vi.fn();
    bus.on('x', () => { throw new Error('boom'); });
    bus.on('x', later);
    await expect(bus.emit('x', {})).rejects.toThrow('boom');
    expect(later).not.toHaveBeenCalled();
  });

  it('unsubscribe removes only that handler', async () => {
    const bus = new EventBus();
    const a = vi.fn();
    const b = vi.fn();
    const off = bus.on('x', a);
    bus.on('x', b);
    off();
    await bus.emit('x', {});
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalled();
    expect(bus.listenerCount('x')).toBe(1);
  });

  it('lets handlers report results back through the payload', async () => {
    const bus = new EventBus();
    bus.on(EVENTS.TOOL_STATUS_CHANGED, (p) => { p.outcome.cancelled = 2; });
    const payload = { outcome: { cancelled: 0 } };
    await bus.emit(EVENTS.TOOL_STATUS_CHANGED, payload);
    expect(payload.outcome.cancelled).toBe(2);
  });
});
