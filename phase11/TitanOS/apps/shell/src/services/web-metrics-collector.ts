/**
 * WebRuntimeCollector - what the browser runtime can genuinely observe
 * (009 sections 6-12, honestly scoped):
 *
 *  - CPU: main-thread congestion - a heartbeat timer measures how much
 *    of the wall clock the event loop was too busy to run timers on
 *    time. A real utilization proxy for the TitanOS web runtime, NOT
 *    an OS-wide figure (that needs the desktop sysinfo collector).
 *  - Memory: the JavaScript heap through performance.memory
 *    (Chromium); null when the runtime does not expose it.
 *  - Disk: navigator.storage.estimate() - the origin storage quota and
 *    usage, which is exactly where the SQLite database image, backups
 *    and plugin state live.
 *  - Processes: the TitanOS runtime entities - open applications with
 *    their lifecycle phase and uptime.
 *  - Network: bytes transferred by the app's own requests since the
 *    previous tick, measured through the resource timing buffer.
 *
 * No simulated values: anything unmeasurable is null and the stream
 * simply omits it (009 section 3: honest, plugin-aware observability).
 */
import type {
  DiskSample,
  MonitoringSample,
  RuntimeProcess,
} from '@titan/types';
import { usePluginStore, useWindowStore } from '@titan/state';
import { listTabs } from '@titan/state';
import type { MetricCollector } from '@titan/core-monitoring-engine';

/** Non-standard Chromium memory API (typed locally; no lib.d.ts entry). */
interface PerformanceMemory {
  readonly usedJSHeapSize: number;
  readonly totalJSHeapSize: number;
  readonly jsHeapSizeLimit: number;
}
type MemoryAwarePerformance = Performance & { memory?: PerformanceMemory };

const HEARTBEAT_MS = 250;
const BYTES_PER_MB = 1024 * 1024;

export class WebRuntimeCollector implements MetricCollector {
  readonly id = 'web-runtime' as const;
  readonly label = 'Web runtime (browser-observable metrics)';

  private readonly heartbeat: ReturnType<typeof setInterval>;
  private lagSamples: number[] = [];
  private lastResourceCount = 0;
  private lastResourceBytes = 0;

  constructor() {
    // Heartbeat probe: measures event-loop delay drift continuously.
    this.heartbeat = setInterval(() => {
      const scheduled = Date.now();
      setTimeout(() => {
        this.lagSamples.push(Date.now() - scheduled);
        if (this.lagSamples.length > 240) {
          this.lagSamples = this.lagSamples.slice(-240);
        }
      }, 0);
    }, HEARTBEAT_MS);
  }

  /** Stop the heartbeat probe (service teardown / tests). */
  dispose(): void {
    clearInterval(this.heartbeat);
  }

  async collect(): Promise<MonitoringSample> {
    const startedAt = performance.now();
    const collectedAt = Date.now();

    const [storage] = await Promise.all([this.storageEstimate()]);

    const memory = readHeap();
    const network = this.networkDelta();
    const sample: MonitoringSample = {
      source: 'web-runtime',
      collectedAt,
      collectionMs: Math.max(0, Math.round(performance.now() - startedAt)),
      cpu: { usagePercent: this.mainThreadLoad(), perCore: null, loadAverages: null },
      memory,
      disks: storage,
      processes: this.runtimeProcesses(collectedAt),
      network,
      temperature: null,
    };
    return sample;
  }

  /** Main-thread congestion over the recent heartbeat window, 0-100. */
  private mainThreadLoad(): number {
    const samples = this.lagSamples;
    if (samples.length === 0) return 0;
    const window = samples.slice(-20); // ~5 s of heartbeats at 250 ms.
    const totalLag = window.reduce((sum, lag) => sum + lag, 0);
    const windowMs = window.length * HEARTBEAT_MS;
    const load = (totalLag / windowMs) * 100;
    return Math.max(0, Math.min(100, Math.round(load * 10) / 10));
  }

  /** Origin storage scope: where the SQLite image actually lives. */
  private async storageEstimate(): Promise<DiskSample[]> {
    if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
      return [];
    }
    try {
      const estimate = await navigator.storage.estimate();
      const total = estimate.quota ?? null;
      const used = estimate.usage ?? null;
      return [
        {
          id: 'origin-storage',
          label: 'Origin storage (SQLite image)',
          totalBytes: total,
          usedBytes: used,
          usagePercent:
            total && total > 0 && used !== null
              ? Math.round((used / total) * 1000) / 10
              : null,
        },
      ];
    } catch {
      return [];
    }
  }

  /** App requests transferred since the previous tick (resource timing). */
  private networkDelta(): { inKbps: number | null; outKbps: number | null } {
    const entries = performance.getEntriesByType('resource');
    let deltaBytes = 0;
    for (let index = this.lastResourceCount; index < entries.length; index += 1) {
      const entry = entries[index] as PerformanceResourceTiming;
      deltaBytes += entry.transferSize ?? 0;
    }
    this.lastResourceCount = entries.length;
    this.lastResourceBytes += deltaBytes;
    // Rate over the default 1 s sampling window (009 section 7); the
    // resource timing buffer cannot split upload from download, so
    // outbound stays null (honest stream).
    const kbps = Math.round((deltaBytes / 1024) * 8 * 10) / 10;
    return { inKbps: kbps, outKbps: null };
  }

  /** Open TitanOS applications as the runtime's "processes" (009 section 12). */
  private runtimeProcesses(now: number): RuntimeProcess[] {
    const windowState = useWindowStore.getState();
    const apps = usePluginStore.getState().apps;
    const phases = usePluginStore.getState().phases;
    const seen = new Set<string>();

    const processes: RuntimeProcess[] = [];
    const addApp = (appId: string): void => {
      if (seen.has(appId)) return;
      const app = apps.find((entry) => entry.id === appId);
      if (!app) return;
      seen.add(appId);
      processes.push({
        id: appId,
        name: app.name,
        cpuPercent: null,
        memoryBytes: null,
        status: phases[appId] ?? 'registered',
        uptimeMs: null,
      });
    };

    for (const tab of listTabs(windowState.root)) {
      addApp(tab.appId);
      const open = tab as { openedAt?: number };
      const process = processes.find((entry) => entry.id === tab.appId);
      if (process && open.openedAt) {
        processes[processes.indexOf(process)] = {
          ...process,
          status: 'running',
          uptimeMs: Math.max(0, now - open.openedAt),
        };
      }
    }
    for (const floating of windowState.floatingWindows) {
      addApp(floating.appId);
    }
    return processes;
  }
}

function readHeap(): MonitoringSample['memory'] {
  const scoped = performance as MemoryAwarePerformance;
  const memory = scoped.memory;
  if (!memory || memory.jsHeapSizeLimit <= 0) {
    return { usageMb: null, totalMb: null, availableMb: null, swapUsageMb: null, swapTotalMb: null };
  }
  return {
    usageMb: Math.round((memory.usedJSHeapSize / BYTES_PER_MB) * 10) / 10,
    totalMb: Math.round((memory.jsHeapSizeLimit / BYTES_PER_MB) * 10) / 10,
    availableMb:
      Math.round(((memory.jsHeapSizeLimit - memory.usedJSHeapSize) / BYTES_PER_MB) * 10) / 10,
    swapUsageMb: null,
    swapTotalMb: null,
  };
}
