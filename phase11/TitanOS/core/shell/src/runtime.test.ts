import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '@titan/events';
import { ShellRuntime } from './runtime';

function createRuntime() {
  const bus = new EventBus();
  const runtime = new ShellRuntime({ bus, version: '0.2.0-test' });
  return { bus, runtime };
}

describe('ShellRuntime', () => {
  it('publishes SYSTEM_STARTING and SYSTEM_READY in order', () => {
    const { bus, runtime } = createRuntime();
    const order: string[] = [];
    bus.subscribe('*', (event) => order.push(event.type));
    runtime.start();
    runtime.advance('initialize');
    runtime.advance('validate');
    runtime.advance('recover');
    runtime.markReady();
    expect(order).toEqual(['SYSTEM_STARTING', 'SYSTEM_READY']);
    expect(runtime.getStage()).toBe('ready');
    expect(runtime.bootDurationMs()).not.toBeNull();
  });

  it('records stage durations', () => {
    const { runtime } = createRuntime();
    runtime.start();
    runtime.advance('initialize');
    runtime.advance('validate');
    runtime.advance('recover');
    runtime.markReady();
    const stages = runtime.getStageRecords().map((record) => record.stage);
    expect(stages).toEqual(['initialize', 'validate', 'recover', 'ready']);
  });

  it('reports failure with SYSTEM_ERROR', () => {
    const { bus, runtime } = createRuntime();
    const events: string[] = [];
    bus.subscribe('SYSTEM_ERROR', (event) => events.push(event.type));
    const fatalSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    runtime.start();
    runtime.markFailed('probe failure');
    expect(events).toEqual(['SYSTEM_ERROR']);
    expect(runtime.getStage()).toBe('failed');
    fatalSpy.mockRestore();
  });

  it('reports recovery state', () => {
    const { bus, runtime } = createRuntime();
    const payloads: unknown[] = [];
    bus.subscribe('SYSTEM_RECOVERY', (event) => payloads.push(event.payload));
    runtime.reportRecovery(true);
    expect(payloads).toEqual([{ restored: true }]);
  });

  it('resets cleanly between boots', () => {
    const { runtime } = createRuntime();
    runtime.start();
    runtime.advance('initialize');
    runtime.reset();
    expect(runtime.getStage()).toBe('bootstrap');
    expect(runtime.getStageRecords()).toHaveLength(0);
  });
});
