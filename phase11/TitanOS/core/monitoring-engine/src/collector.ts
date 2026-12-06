import type { MonitoringSample, MonitoringSource } from '@titan/types';

/**
 * MetricCollector - the port every runtime implements (009 sections 2, 6):
 * desktop collects through sysinfo (Rust monitoring-core over Tauri IPC),
 * the web runtime measures what the browser can genuinely observe. The
 * engine treats collectors as untrusted: output is validated before use.
 */
export interface MetricCollector {
  /** Collector identity, mirrored on every sample. */
  readonly id: MonitoringSource;
  /** Human-readable label for the System Monitor surface. */
  readonly label: string;
  /** Collect one sample. May be async (Tauri invoke, storage estimates). */
  collect(): MonitoringSample | Promise<MonitoringSample>;
}
