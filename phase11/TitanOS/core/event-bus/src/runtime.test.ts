import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWindowStore } from '@titan/state';
import { getEventBus, getEventBusStats, initEventBus, resetEventBusForTests } from './runtime';

describe('core/event-bus runtime', () => {
  beforeEach(() => {
    resetEventBusForTests();
  });

  it('returns the same singleton instance', () => {
    const a = initEventBus();
    const b = getEventBus();
    expect(a).toBe(b);
  });

  it('routes critical events to the error logger', () => {
    const bus = initEventBus();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    bus.publish('SYSTEM_ERROR', { reason: 'probe' }, { source: 'test' });
    expect(errorSpy).toHaveBeenCalledOnce();
    errorSpy.mockRestore();
  });

  it('binds state stores so store mutations flow through the shared bus', () => {
    const bus = initEventBus();
    const seen: string[] = [];
    bus.subscribe('LAYOUT_UPDATED', (event) => seen.push(event.type));
    useWindowStore.getState().setPaneSizes('split_probe', [50, 50]);
    expect(seen).toContain('LAYOUT_UPDATED');
  });

  it('exposes stats through the runtime helper', () => {
    const bus = initEventBus();
    bus.publish('NOTE_UPDATED', {}, { source: 'test' });
    expect(getEventBusStats().published).toBeGreaterThan(0);
  });
});
