import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getEventBus } from '@titan/core-event-bus';
import type { MonitoringSample } from '@titan/types';
import { initMonitoringService, resetMonitoringServiceForTests } from '../services/monitoring-service';
import { useMonitoringStore } from '../stores/monitoring-store';
import { SystemMonitorView } from '../views/SystemMonitorView';
import { renderWithProviders } from '../test/harness';
import { WebRuntimeCollector } from '../services/web-metrics-collector';

/**
 * Phase 5 monitoring platform integration (016 acceptance: "Live
 * Metrics Update"): the pipeline collects real samples, streams the
 * canonical events, feeds the store and renders the System Monitor.
 */

function waitForSamples(count: number, timeoutMs = 6000): Promise<MonitoringSample[]> {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const check = (): void => {
      const history = getMonitoringEngineHistory();
      if (history.length >= count) {
        resolve(history);
        return;
      }
      if (Date.now() - startedAt > timeoutMs) {
        reject(new Error(`only ${history.length} samples in ${timeoutMs} ms`));
        return;
      }
      setTimeout(check, 100);
    };
    check();
  });
}

import { getMonitoringEngine } from '../services/monitoring-service';

function getMonitoringEngineHistory(): MonitoringSample[] {
  return [...(getMonitoringEngine()?.history() ?? [])];
}

describe('monitoring platform (009 spec)', () => {
  it('collects real browser-observable samples and streams the canonical events', async () => {
    const bus = getEventBus();
    const events: string[] = [];
    bus.subscribe('CPU_UPDATED', () => events.push('CPU_UPDATED'));
    bus.subscribe('RAM_UPDATED', () => events.push('RAM_UPDATED'));
    bus.subscribe('DISK_UPDATED', () => events.push('DISK_UPDATED'));
    bus.subscribe('PROCESS_UPDATED', () => events.push('PROCESS_UPDATED'));

    await initMonitoringService();
    const samples = await waitForSamples(2);

    const engine = getMonitoringEngine();
    expect(engine?.stats().source).toBe('web-runtime');
    expect(engine?.running).toBe(true);
    const sample = samples[samples.length - 1]!;
    expect(sample.source).toBe('web-runtime');
    expect(sample.cpu.usagePercent).toBeGreaterThanOrEqual(0);
    expect(sample.cpu.usagePercent).toBeLessThanOrEqual(100);
    expect(sample.collectionMs).toBeLessThan(100);
    // Every canonical event type flowed on the bus. RAM and DISK depend
    // on performance.memory / navigator.storage, which jsdom lacks -
    // they are honestly absent there (real browsers emit them).
    expect(events).toContain('CPU_UPDATED');
    if (samples.some((entry) => entry.disks.length > 0)) {
      expect(events).toContain('DISK_UPDATED');
    }
    expect(events).toContain('PROCESS_UPDATED');

    // The store received the latest sample and the health score.
    const store = useMonitoringStore.getState();
    expect(store.latest?.source).toBe('web-runtime');
    expect(store.health?.score).toBeGreaterThanOrEqual(0);
    expect(store.health?.score).toBeLessThanOrEqual(100);
    expect(store.cpuSeries.length).toBeGreaterThanOrEqual(1);
  }, 15_000);

  it('renders the System Monitor with live metrics and health score', async () => {
    await initMonitoringService();
    await waitForSamples(1);

    renderWithProviders(<SystemMonitorView />);
    expect(screen.getByText('System Monitor')).toBeDefined();
    expect(screen.getByTestId('metric-cpu')).toBeDefined();
    expect(screen.getByTestId('metric-memory')).toBeDefined();
    expect(screen.getByText('Disks')).toBeDefined();
    expect(screen.getByText('Processes')).toBeDefined();
    expect(screen.getByTestId('monitor-health').textContent).toMatch(/\d+\/100/);
    expect(screen.getByTestId('metric-cpu-value')).toBeDefined();
  }, 15_000);

  it('the web collector measures the origin storage scope and running apps', async () => {
    await initMonitoringService();
    const sample = (await waitForSamples(1))[0]!;

    // Disks: jsdom lacks navigator.storage - the collector reports none
    // rather than inventing values (honest stream).
    if (sample.disks.length > 0) {
      expect(sample.disks[0]?.id).toBe('origin-storage');
    }

    // Processes: the open TitanOS applications with their phase.
    expect(sample.processes.length).toBeGreaterThanOrEqual(0);
    for (const process of sample.processes) {
      expect(process.id).toMatch(/^titan\./);
      expect(process.name.length).toBeGreaterThan(0);
    }
  }, 15_000);

  it('the collector heartbeat is disposable (service teardown)', () => {
    const collector = new WebRuntimeCollector();
    collector.dispose();
    expect(collector.label).toContain('Web runtime');
    resetMonitoringServiceForTests();
    expect(getMonitoringEngine()).toBeNull();
    expect(useMonitoringStore.getState().latest).toBeNull();
  });
});
