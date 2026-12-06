/**
 * Buffers push events keyed by an async session id (e.g. `searchId`) that arrive while the
 * start IPC call is still in flight, then replays only the events matching the resolved id
 * in arrival order. Events for other ids (such as a recently cancelled session) are discarded
 * on `bind()` or `reset()`, and events arriving while idle are ignored.
 */
export interface PendingEventBuffer<T> {
  /** Enter the pending-start state; clears any previous active id and buffered events. */
  begin(): void;
  /**
   * Route an incoming event for `id`.
   * Returns `true` when `id` is the bound active id (caller should apply it immediately),
   * or `false` when it was buffered (while pending) or ignored (idle / mismatched id).
   */
  accept(id: string, event: T): boolean;
  /**
   * Bind the resolved `id`, exit pending state, clear the buffer, and return any buffered
   * events for `id` in arrival order.
   */
  bind(id: string): T[];
  /** Clear the active id if it matches `id` (e.g. when a terminal "done" event is handled). */
  complete(id: string): void;
  /** Exit pending/active state, discard all buffered events, and return the previous active id (if any). */
  reset(): string | null;
  /** Currently bound active id, or `null` when idle or still pending. */
  getActiveId(): string | null;
}

export function createPendingEventBuffer<T>(): PendingEventBuffer<T> {
  let pending = false;
  let activeId: string | null = null;
  const buffered = new Map<string, T[]>();

  return {
    begin() {
      pending = true;
      activeId = null;
      buffered.clear();
    },

    accept(id: string, event: T): boolean {
      if (activeId !== null) {
        return id === activeId;
      }
      if (!pending) {
        return false;
      }
      const list = buffered.get(id);
      if (list) {
        list.push(event);
      } else {
        buffered.set(id, [event]);
      }
      return false;
    },

    bind(id: string): T[] {
      const early = buffered.get(id) ?? [];
      buffered.clear();
      pending = false;
      activeId = id;
      return early;
    },

    complete(id: string) {
      if (activeId === id) {
        activeId = null;
      }
    },

    reset(): string | null {
      const previous = activeId;
      pending = false;
      activeId = null;
      buffered.clear();
      return previous;
    },

    getActiveId(): string | null {
      return activeId;
    },
  };
}
