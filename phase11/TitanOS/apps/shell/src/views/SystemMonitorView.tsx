import { Activity, Cpu, Gauge, HardDrive, MemoryStick, Network, Zap } from 'lucide-react';
import type { DiskSample, RuntimeProcess } from '@titan/types';
import { Badge, Panel, PanelHeader } from '@titan/ui';
import { useMonitoringStore } from '../stores/monitoring-store';

/**
 * SystemMonitorView - the Phase 5 monitoring surface (009 sections 34-37):
 * live CPU, memory, disk, network, event-bus and process metrics with the
 * system health score, refreshed every second from the monitoring stream.
 */
export function SystemMonitorView() {
  const latest = useMonitoringStore((state) => state.latest);
  const health = useMonitoringStore((state) => state.health);
  const cpuSeries = useMonitoringStore((state) => state.cpuSeries);
  const ramSeries = useMonitoringStore((state) => state.ramSeries);
  const busStats = useMonitoringStore((state) => state.busStats);
  const engineStats = useMonitoringStore((state) => state.engineStats);
  const updatedAt = useMonitoringStore((state) => state.updatedAt);

  if (!latest || !health) {
    return (
      <div className="scrollbar-thin h-full w-full overflow-y-auto p-5">
        <Panel>
          <PanelHeader
            title="Waiting for the first sample"
            description="The monitoring pipeline starts during the monitoring boot stage."
          />
        </Panel>
      </div>
    );
  }

  const memoryPercent =
    latest.memory.totalMb && latest.memory.totalMb > 0
      ? ((latest.memory.usageMb ?? 0) / latest.memory.totalMb) * 100
      : null;

  return (
    <div className="scrollbar-thin h-full w-full overflow-y-auto p-5">
      <div className="mx-auto flex max-w-4xl flex-col gap-4">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              <Activity size={18} /> System Monitor
            </h1>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {engineStats
                ? `Live · sampling every ${(engineStats.intervalMs / 1000).toFixed(0)} s · ${latest.source === 'desktop-sysinfo' ? 'sysinfo (desktop runtime)' : 'browser-observable metrics (web runtime)'}`
                : 'Live monitoring stream'}
              {updatedAt ? ` · updated ${new Date(updatedAt).toLocaleTimeString()}` : ''}
            </p>
          </div>
          <HealthBadge score={health.score} status={health.status} />
        </header>

        <div className="grid gap-3 sm:grid-cols-2">
          <MetricCard
            icon={<Cpu size={16} />}
            title="CPU"
            value={`${latest.cpu.usagePercent.toFixed(1)}%`}
            series={cpuSeries}
            detail={
              latest.cpu.perCore && latest.cpu.perCore.length > 0
                ? `${latest.cpu.perCore.length} cores`
                : latest.source === 'web-runtime'
                  ? 'main-thread load (event-loop congestion)'
                  : undefined
            }
          />
          <MetricCard
            icon={<MemoryStick size={16} />}
            title="Memory"
            value={
              latest.memory.usageMb !== null
                ? `${formatMb(latest.memory.usageMb)} / ${latest.memory.totalMb ? formatMb(latest.memory.totalMb) : '?'}`
                : 'not measurable'
            }
            series={ramSeries}
            detail={
              memoryPercent !== null
                ? `${memoryPercent.toFixed(1)}% of the heap limit${latest.memory.swapUsageMb ? ` · swap ${formatMb(latest.memory.swapUsageMb)}` : ''}`
                : 'the runtime does not expose heap usage'
            }
          />
        </div>

        <Panel>
          <PanelHeader title="Disks" description="Mounted volumes and storage scopes" />
          <div className="flex flex-col gap-3 px-4 py-3">
            {latest.disks.length === 0 ? (
              <p className="text-xs text-muted-foreground">No storage scope is measurable.</p>
            ) : (
              latest.disks.map((disk) => <DiskRow key={disk.id} disk={disk} />)
            )}
          </div>
        </Panel>

        <div className="grid gap-3 sm:grid-cols-2">
          <Panel className="p-4">
            <p className="flex items-center gap-2 text-sm font-medium">
              <Network size={15} /> Network
            </p>
            <p className="mt-2 text-2xl font-semibold tabular-nums">
              {latest.network.inKbps !== null ? `${latest.network.inKbps.toFixed(1)}` : '--'}
              <span className="ml-1 text-xs font-normal text-muted-foreground">kbps in</span>
              {latest.network.outKbps !== null ? (
                <>
                  <span className="mx-1 text-muted-foreground">·</span>
                  {latest.network.outKbps.toFixed(1)}
                  <span className="ml-1 text-xs font-normal text-muted-foreground">out</span>
                </>
              ) : null}
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {latest.source === 'web-runtime'
                ? 'App request traffic since the previous tick'
                : 'Host network throughput'}
            </p>
          </Panel>
          <Panel className="p-4">
            <p className="flex items-center gap-2 text-sm font-medium">
              <Zap size={15} /> Event bus
            </p>
            <p className="mt-2 text-2xl font-semibold tabular-nums">
              {busStats ? busStats.published.toLocaleString() : '--'}
              <span className="ml-1 text-xs font-normal text-muted-foreground">events published</span>
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {busStats
                ? `${busStats.delivered.toLocaleString()} delivered · ${busStats.subscriberCount} subscribers · ${busStats.deadLettered} dead-lettered`
                : 'no statistics yet'}
            </p>
          </Panel>
        </div>

        <Panel>
          <PanelHeader
            title="Processes"
            description={
              latest.source === 'web-runtime'
                ? 'Open TitanOS applications (the web runtime has no OS process list)'
                : 'Top processes by CPU, then memory'
            }
          />
          <div className="overflow-x-auto px-1 pb-1">
            <table className="w-full text-left text-xs">
              <thead className="text-muted-foreground">
                <tr className="border-b border-border">
                  <th className="px-3 py-2 font-medium">Name</th>
                  <th className="px-3 py-2 font-medium">Id</th>
                  <th className="px-3 py-2 font-medium">CPU</th>
                  <th className="px-3 py-2 font-medium">Memory</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Uptime</th>
                </tr>
              </thead>
              <tbody>
                {latest.processes.length === 0 ? (
                  <tr>
                    <td className="px-3 py-2 text-muted-foreground" colSpan={6}>
                      Nothing running.
                    </td>
                  </tr>
                ) : (
                  latest.processes.slice(0, 12).map((process) => (
                    <ProcessRow key={process.id} process={process} />
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel>
          <PanelHeader title="Health factors" description="Weighted CPU 40% · memory 40% · disk 20% (009 section 33)" />
          <div className="flex flex-col gap-2 px-4 py-3">
            {health.factors.map((factor) => (
              <div key={factor.label} className="flex items-center gap-3">
                <span className="w-16 text-xs font-medium">{factor.label}</span>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full rounded-full ${
                      factor.score >= 80 ? 'bg-emerald-500' : factor.score >= 60 ? 'bg-amber-500' : 'bg-red-500'
                    }`}
                    style={{ width: `${factor.score}%` }}
                  />
                </div>
                <span className="w-10 text-right text-xs tabular-nums">{factor.score}</span>
                <span className="w-64 truncate text-[11px] text-muted-foreground" title={factor.detail}>
                  {factor.detail}
                </span>
              </div>
            ))}
            {engineStats ? (
              <p className="mt-1 text-[11px] text-muted-foreground">
                {engineStats.samples} samples collected · {engineStats.persisted} persisted ·
                collection {engineStats.lastCollectionMs ?? 0} ms
                {engineStats.errors > 0 ? ` · ${engineStats.errors} failed ticks` : ''}
              </p>
            ) : null}
          </div>
        </Panel>
      </div>
    </div>
  );
}

function HealthBadge({ score, status }: { score: number; status: string }) {
  const variant =
    status === 'good' ? 'success' : status === 'warn' ? 'warning' : 'destructive';
  return (
    <Badge variant={variant} data-testid="monitor-health" className="gap-1.5 px-3 py-1 text-xs">
      <Gauge size={12} /> {score}/100 {status}
    </Badge>
  );
}

function MetricCard({
  icon,
  title,
  value,
  detail,
  series,
}: {
  icon: React.ReactNode;
  title: string;
  value: string;
  detail?: string;
  series: readonly number[];
}) {
  return (
    <Panel className="flex flex-col gap-2 p-4" data-testid={`metric-${title.toLowerCase()}`}>
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-2 text-sm font-medium">
          {icon} {title}
        </p>
        <span className="text-2xl font-semibold tabular-nums" data-testid={`metric-${title.toLowerCase()}-value`}>
          {value}
        </span>
      </div>
      <Sparkline series={series} />
      {detail ? <p className="text-[11px] text-muted-foreground">{detail}</p> : null}
    </Panel>
  );
}

/** Minimal live sparkline without a chart dependency (ECharts arrives with Phase 6 dashboards). */
function Sparkline({ series }: { series: readonly number[] }) {
  const max = Math.max(100, ...series);
  const points = series.length > 1 ? series : [...series, ...series];
  return (
    <svg
      viewBox={`0 0 ${Math.max(points.length, 2) - 1} 100`}
      preserveAspectRatio="none"
      className="h-10 w-full text-primary"
      role="img"
      aria-label="recent utilization"
      data-testid="sparkline"
    >
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
        points={points
          .map((value, index) => `${index},${100 - (value / max) * 100}`)
          .join(' ')}
      />
    </svg>
  );
}

function DiskRow({ disk }: { disk: DiskSample }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="min-w-0 truncate font-medium" title={disk.id}>
          <HardDrive size={12} className="mr-1.5 inline" />
          {disk.label}
        </span>
        <span className="tabular-nums text-muted-foreground">
          {disk.usedBytes !== null && disk.totalBytes !== null
            ? `${formatBytes(disk.usedBytes)} / ${formatBytes(disk.totalBytes)}`
            : disk.usagePercent !== null
              ? `${disk.usagePercent.toFixed(1)}%`
              : 'usage not measurable'}
          {disk.usagePercent !== null ? ` · ${disk.usagePercent.toFixed(1)}%` : ''}
        </span>
      </div>
      {disk.usagePercent !== null ? (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div
            className={`h-full rounded-full ${
              disk.usagePercent >= 90 ? 'bg-red-500' : disk.usagePercent >= 75 ? 'bg-amber-500' : 'bg-emerald-500'
            }`}
            style={{ width: `${disk.usagePercent}%` }}
          />
        </div>
      ) : null}
    </div>
  );
}

function ProcessRow({ process }: { process: RuntimeProcess }) {
  return (
    <tr className="border-b border-border/50 last:border-0">
      <td className="px-3 py-1.5 font-medium">{process.name}</td>
      <td className="px-3 py-1.5 font-mono text-[11px] text-muted-foreground">{process.id}</td>
      <td className="px-3 py-1.5 tabular-nums">
        {process.cpuPercent !== null ? `${process.cpuPercent.toFixed(1)}%` : '--'}
      </td>
      <td className="px-3 py-1.5 tabular-nums">
        {process.memoryBytes !== null ? formatBytes(process.memoryBytes) : '--'}
      </td>
      <td className="px-3 py-1.5 text-muted-foreground">{process.status ?? '--'}</td>
      <td className="px-3 py-1.5 tabular-nums text-muted-foreground">
        {process.uptimeMs !== null ? formatUptime(process.uptimeMs) : '--'}
      </td>
    </tr>
  );
}

function formatMb(value: number): string {
  return value >= 1024 ? `${(value / 1024).toFixed(1)} GB` : `${Math.round(value)} MB`;
}

function formatBytes(value: number): string {
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(1)} GB`;
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(0)} MB`;
  return `${Math.round(value / 1024)} KB`;
}

function formatUptime(ms: number): string {
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`;
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)}m`;
  return `${(ms / 3_600_000).toFixed(1)}h`;
}
