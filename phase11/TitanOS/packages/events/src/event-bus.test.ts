import { describe, expect, it, vi } from 'vitest';
import { EventBus } from './event-bus';

describe('EventBus', () => {
  it('publishes an event wrapped in the TitanEvent envelope', () => {
    const bus = new EventBus();
    const seen: string[] = [];
    bus.subscribe<{ value: number }>('NOTE_CREATED', (event) => {
      seen.push(event.type);
      expect(event.payload.value).toBe(7);
    });
    const event = bus.publish('NOTE_CREATED', { value: 7 }, { source: 'notepad' });
    expect(event.type).toBe('NOTE_CREATED');
    expect(event.source).toBe('notepad');
    expect(event.version).toBe(1);
    expect(event.timestamp).toBeGreaterThan(0);
    expect(event.id.length).toBeGreaterThan(0);
    expect(seen).toEqual(['NOTE_CREATED']);
  });

  it('delivers to multiple subscribers and supports unsubscribe', () => {
    const bus = new EventBus();
    const a = vi.fn();
    const b = vi.fn();
    const offA = bus.subscribe('TASK_CREATED', a);
    bus.subscribe('TASK_CREATED', b);
    bus.publish('TASK_CREATED', {});
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);

    offA();
    bus.publish('TASK_CREATED', {});
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(2);
    bus.unsubscribe('TASK_CREATED', b);
    bus.publish('TASK_CREATED', {});
    expect(b).toHaveBeenCalledTimes(2);
  });

  it('supports wildcard subscribers', () => {
    const bus = new EventBus();
    const all = vi.fn();
    bus.subscribe('*', all);
    bus.publish('CPU_UPDATED', 12);
    bus.publish('RAM_UPDATED', 30);
    expect(all).toHaveBeenCalledTimes(2);
  });

  it('replays recent history', () => {
    const bus = new EventBus({ historyLimit: 3 });
    bus.publish('ONE', 1);
    bus.publish('TWO', 2);
    bus.publish('THREE', 3);
    bus.publish('FOUR', 4);
    const replayed = bus.replay(2);
    expect(replayed.map((e) => e.type)).toEqual(['THREE', 'FOUR']);
    expect(bus.replay(0)).toEqual([]);
    expect(bus.replay(10)).toHaveLength(3);
  });

  it('captures throwing subscribers on the dead letter queue without breaking publishers', () => {
    const bus = new EventBus();
    const good = vi.fn();
    bus.subscribe('APP_CRASHED', () => {
      throw new Error('subscriber exploded');
    });
    bus.subscribe('APP_CRASHED', good);
    expect(() => bus.publish('APP_CRASHED', { appId: 'x' })).not.toThrow();
    expect(good).toHaveBeenCalledTimes(1);
    expect(bus.deadLetterQueue()).toHaveLength(1);
    expect(bus.lastError()?.message).toBe('subscriber exploded');
  });

  it('tracks stats for observability', () => {
    const bus = new EventBus();
    const handler = vi.fn();
    bus.subscribe('LAYOUT_UPDATED', handler);
    bus.publish('LAYOUT_UPDATED', {});
    bus.publish('UNKNOWN_EVENT_TYPE', {});
    const stats = bus.getStats();
    expect(stats.published).toBe(2);
    expect(stats.delivered).toBe(1);
    expect(stats.subscriberCount).toBe(1);
    expect(stats.deadLettered).toBe(0);
  });

  it('applies default priorities from the event catalog', () => {
    const bus = new EventBus();
    const normal = bus.publish('NOTE_UPDATED', {});
    const critical = bus.publish('SYSTEM_ERROR', {});
    expect(normal.priority).toBe('normal');
    expect(critical.priority).toBe('critical');
  });

  it('rejects invalid publish calls', () => {
    const bus = new EventBus();
    expect(() => bus.publish('', {})).toThrow();
    // @ts-expect-error runtime guard against non-function handlers
    expect(() => bus.subscribe('X', null)).toThrow();
  });
});
