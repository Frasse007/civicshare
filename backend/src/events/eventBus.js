/**
 * In-process domain event bus (Observer pattern).
 * Publishers say WHAT happened ("a tool's status changed"); subscribers decide WHAT TO DO about it
 * ("cancel pending bookings", "notify the borrower"). The tool service therefore never imports the
 * reservation or notification code, so each side can change or be tested independently.
 */
export const EVENTS = Object.freeze({
  TOOL_STATUS_CHANGED: 'tool.statusChanged',
  RESERVATION_CREATED: 'reservation.created',
  RESERVATION_PICKED_UP: 'reservation.pickedUp',
  RESERVATION_RETURNED: 'reservation.returned',
});

export class EventBus {
  #handlers = new Map();

  // Subscribes `handler` to `event`. Returns an unsubscribe function.
  on(event, handler) {
    const list = this.#handlers.get(event) ?? [];
    list.push(handler);
    this.#handlers.set(event, list);
    return () => this.#handlers.set(event, (this.#handlers.get(event) ?? []).filter((h) => h !== handler));
  }

  // Runs every handler for `event` in order and waits for each. Rejects on the first failure.
  async emit(event, payload) {
    for (const handler of this.#handlers.get(event) ?? []) {
      await handler(payload);
    }
  }

  listenerCount(event) {
    return (this.#handlers.get(event) ?? []).length;
  }
}

// Shared application bus. Tests create their own `new EventBus()` for isolation.
export const eventBus = new EventBus();
