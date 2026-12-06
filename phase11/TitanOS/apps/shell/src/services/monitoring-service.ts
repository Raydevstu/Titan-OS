/**
 * monitoring-service - the shell's monitoring pipeline bootstrap
 * (Phase 5, 009-Monitoring-and-Observability-Engine-Spec).
 *
 * Collector -> engine -> event bus + store + SQLite (009 section 2):
 * the service selects the collector for the runtime (sysinfo through
 * Tauri IPC on desktop, browser-observable metrics on the web), starts
 * the 1-second sampling engine, streams the canonical events on the
 * shared bus, pushes every sample into the monitoring store and hands
 * every 10th sample to the persistence swap point (SqliteMetricStore,
 * migration 0007). Failures degrade: monitoring never bricks the boot.
 */
import { getEventBus, getEventBusStats } from '@titan/core-event-bus';
import {
  InMemoryMetricSink,
  MonitoringEngine,
  type MetricCollector,
  type MetricSink,
} from '@titan/core-monitoring-engine';
import { getLogger } from '@titan/logging';
import { useMonitoringStore } from '../stores/monitoring-store';
import { shellService } from './shell-service';
import { getShellDatabase } from './database-service';
import { WebRuntimeCollector } from './web-metrics-collector';
import { DesktopMetricsCollector } from './desktop-metrics-collector';

const log = getLogger('monitoring-service');

let engine: MonitoringEngine | null = null;
let enginePromise: Promise<MonitoringEngine> | null = null;
let collector: MetricCollector | null = null;

/**
 * Initialize the monitoring pipeline (boot stage, 008 section 3).
 * Idempotent; uses the SQLite metric store when the database is
 * available and the in-memory sink otherwise.
 */
export async function initMonitoringService(): Promise<MonitoringEngine> {
  if (engine) return engine;
  if (enginePromise) return enginePromise;
  enginePromise = (async () => {
    const database = await getShellDatabase();
    const sink: MetricSink = database ? database.metricStore : new InMemoryMetricSink();
    if (!database) {
      log.warn('metric history will not persist (no database)');
    }

    const selected = createCollector(shellService.detectMode());
    const running = new MonitoringEngine({
      collector: selected,
      sink,
      onEvent: (type, payload) => {
        getEventBus().publish(type, payload, { source: 'monitoring-engine' });
      },
      onSample: (sample, health) => {
        useMonitoringStore
          .getState()
          .apply(sample, health, running.stats(), getEventBusStats());
      },
      onError: (error) => {
        log.warn('monitoring tick failed', {
          error: error instanceof Error ? error.message : String(error),
        });
      },
    });
    running.start();
    engine = running;
    collector = selected;
    log.info('monitoring pipeline started', {
      source: selected.id,
      persisted: database !== null,
    });
    return running;
  })();
  return enginePromise;
}

/** The running engine (null before initMonitoringService resolves). */
export function getMonitoringEngine(): MonitoringEngine | null {
  return engine;
}

/** Test seam: stop the engine and drop all monitoring state. */
export function resetMonitoringServiceForTests(): void {
  engine?.stop();
  (collector as { dispose?: () => void } | null)?.dispose?.();
  engine = null;
  enginePromise = null;
  collector = null;
  useMonitoringStore.getState().reset();
}

function createCollector(mode: 'web' | 'desktop'): MetricCollector {
  return mode === 'desktop' ? new DesktopMetricsCollector() : new WebRuntimeCollector();
}
