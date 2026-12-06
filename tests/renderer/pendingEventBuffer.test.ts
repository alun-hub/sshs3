import { describe, it, expect } from 'vitest';
import { createPendingEventBuffer } from '../../src/renderer/src/lib/pendingEventBuffer';

describe('createPendingEventBuffer', () => {
  it('ignores events while idle', () => {
    const buf = createPendingEventBuffer<string>();
    expect(buf.getActiveId()).toBeNull();
    expect(buf.accept('s1', 'result')).toBe(false);
    expect(buf.bind('s1')).toEqual([]);
  });

  it('buffers events while pending and replays only those matching the bound id in order', () => {
    const buf = createPendingEventBuffer<string>();
    buf.begin();

    expect(buf.accept('stale', 'old-result')).toBe(false);
    expect(buf.accept('s1', 'r1')).toBe(false);
    expect(buf.accept('stale', 'old-done')).toBe(false);
    expect(buf.accept('s1', 'r2')).toBe(false);
    expect(buf.accept('s1', 'done')).toBe(false);

    expect(buf.bind('s1')).toEqual(['r1', 'r2', 'done']);
    expect(buf.getActiveId()).toBe('s1');
    // Subsequent events for the bound id apply immediately; others are ignored.
    expect(buf.accept('s1', 'r3')).toBe(true);
    expect(buf.accept('stale', 'x')).toBe(false);
  });

  it('clears the active id on matching complete() and ignores stray events afterwards', () => {
    const buf = createPendingEventBuffer<string>();
    buf.begin();
    buf.bind('s1');

    buf.complete('other');
    expect(buf.getActiveId()).toBe('s1');

    buf.complete('s1');
    expect(buf.getActiveId()).toBeNull();
    expect(buf.accept('s1', 'late')).toBe(false);
  });

  it('discards buffered events and returns the previous active id on reset()', () => {
    const buf = createPendingEventBuffer<string>();
    buf.begin();
    buf.accept('s1', 'early');
    expect(buf.reset()).toBeNull();
    expect(buf.accept('s1', 'after-reset')).toBe(false);

    buf.begin();
    expect(buf.bind('s1')).toEqual([]);
    expect(buf.reset()).toBe('s1');
    expect(buf.getActiveId()).toBeNull();
    expect(buf.reset()).toBeNull();
  });
});
