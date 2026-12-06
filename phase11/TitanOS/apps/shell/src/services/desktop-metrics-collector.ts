/**
 * DesktopMetricsCollector - real system metrics through the Rust
 * monitoring-core crate (009 sections 6-12): CPU total + per core + load
 * averages, memory + swap, mounted volumes and the top processes, all
 * collected by sysinfo in the Tauri host (`monitoring_collect` IPC
 * command) and mapped 1:1 onto the TypeScript MonitoringSample contract.
 */
import type { MonitoringSample, RuntimeProcess } from '@titan/types';
import type { MetricCollector } from '@titan/core-monitoring-engine';

/** Wire format returned by the `monitoring_collect` Tauri command. */
interface WireSample {
  source: string;
  collected_at: number;
  collection_ms: number;
  cpu: { usage_percent: number; per_core?: number[]; load_averages?: number[] };
  memory: {
    usage_mb: number | null;
    total_mb: number | null;
    available_mb: number | null;
    swap_usage_mb: number | null;
    swap_total_mb: number | null;
  };
  disks: Array<{
    id: string;
    label: string;
    total_bytes: number | null;
    used_bytes: number | null;
    usage_percent: number | null;
  }>;
  processes: Array<{
    id: string;
    name: string;
    cpu_percent: number | null;
    memory_bytes: number | null;
    status: string | null;
    uptime_ms: number | null;
  }>;
  network: { in_kbps: number | null; out_kbps: number | null };
  temperature: number | null;
}

export class DesktopMetricsCollector implements MetricCollector {
  readonly id = 'desktop-sysinfo' as const;
  readonly label = 'Desktop runtime (sysinfo)';

  async collect(): Promise<MonitoringSample> {
    const { invoke } = await import('@tauri-apps/api/core');
    const wire = await invoke<WireSample>('monitoring_collect', { processLimit: 15 });
    return {
      source: 'desktop-sysinfo',
      collectedAt: wire.collected_at,
      collectionMs: wire.collection_ms,
      cpu: {
        usagePercent: wire.cpu.usage_percent,
        perCore: wire.cpu.per_core ?? null,
        loadAverages: wire.cpu.load_averages ?? null,
      },
      memory: {
        usageMb: wire.memory.usage_mb,
        totalMb: wire.memory.total_mb,
        availableMb: wire.memory.available_mb,
        swapUsageMb: wire.memory.swap_usage_mb,
        swapTotalMb: wire.memory.swap_total_mb,
      },
      disks: wire.disks.map((disk) => ({
        id: disk.id,
        label: disk.label,
        totalBytes: disk.total_bytes,
        usedBytes: disk.used_bytes,
        usagePercent: disk.usage_percent,
      })),
      processes: wire.processes.map(mapProcess),
      network: { inKbps: wire.network.in_kbps, outKbps: wire.network.out_kbps },
      temperature: wire.temperature,
    };
  }
}

function mapProcess(process: WireSample['processes'][number]): RuntimeProcess {
  return {
    id: process.id,
    name: process.name,
    cpuPercent: process.cpu_percent,
    memoryBytes: process.memory_bytes,
    status: process.status,
    uptimeMs: process.uptime_ms,
  };
}
