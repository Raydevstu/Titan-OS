import { useMemo } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import type { WidgetInstanceInfo } from '@titan/types';
import { useMonitoringStore } from '../../stores/monitoring-store';
import { EChartWidget, resolveChartPalette } from './EChartWidget';
import { marketplaceWidgetBodyFor } from './marketplace-widget';

/**
 * The Phase 6 monitoring widgets (016 roadmap): CPU, RAM and Disk fed
 * by the Phase 5 monitoring pipeline (011 section 12: Monitoring
 * Engine + Event Bus data sources). Every widget body re-reads the
 * monitoring store only when ITS refresh policy ticks - a 'manual'
 * widget freezes its last reading until the user refreshes it
 * (011 section 27), a 'realtime' widget follows the 1-second stream.
 */
export function CpuWidgetBody({ info }: { info: WidgetInstanceInfo }) {
  // Policy-gated pull: recompute when this widget ticked (011 section 27).
  const tick = info.refreshCount;
  const snapshot = useMemo(() => {
    const { latest } = useMonitoringStore.getState();
    const series = useMonitoringStore.getState().cpuSeries;
    return { usage: latest?.cpu.usagePercent ?? null, series: [...series] };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);

  const option = useMemo<EChartsCoreOption>(
    () => cpuOption(snapshot.series),
     
    [snapshot],
  );

  return (
    <div className="flex h-full flex-col gap-1.5" data-testid="widget-body-metrics.cpu">
      <p className="text-2xl font-semibold tabular-nums" data-testid="widget-value-metrics.cpu">
        {snapshot.usage !== null ? `${snapshot.usage.toFixed(1)}%` : '--'}
      </p>
      <div className="min-h-0 flex-1">
        <EChartWidget option={option} testId={`widget-chart-${info.id}`} />
      </div>
    </div>
  );
}

export function RamWidgetBody({ info }: { info: WidgetInstanceInfo }) {
  const tick = info.refreshCount;
  const snapshot = useMemo(() => {
    const { latest } = useMonitoringStore.getState();
    const series = useMonitoringStore.getState().ramSeries;
    return { memory: latest?.memory ?? null, series: [...series] };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);

  const option = useMemo<EChartsCoreOption>(
    () => ramOption(snapshot.series),
     
    [snapshot],
  );

  const usage = snapshot.memory?.usageMb ?? null;
  return (
    <div className="flex h-full flex-col gap-1.5" data-testid="widget-body-metrics.ram">
      <p className="text-2xl font-semibold tabular-nums" data-testid="widget-value-metrics.ram">
        {usage !== null ? `${formatMb(usage)} / ${snapshot.memory?.totalMb ? formatMb(snapshot.memory.totalMb) : '?'}` : 'not measurable'}
      </p>
      <div className="min-h-0 flex-1">
        <EChartWidget option={option} testId={`widget-chart-${info.id}`} />
      </div>
    </div>
  );
}

export function DiskWidgetBody({ info }: { info: WidgetInstanceInfo }) {
  const tick = info.refreshCount;
  const snapshot = useMemo(() => {
    const { latest } = useMonitoringStore.getState();
    return { disks: latest?.disks.map((disk) => ({ ...disk })) ?? [] };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);

  const option = useMemo<EChartsCoreOption>(
    () => diskOption(snapshot.disks),
     
    [snapshot],
  );

  return (
    <div className="flex h-full flex-col gap-1.5" data-testid="widget-body-metrics.disk">
      <p className="text-xs text-muted-foreground" data-testid="widget-value-metrics.disk">
        {snapshot.disks.length === 0
          ? 'No storage scope is measurable in this runtime.'
          : snapshot.disks
              .map((disk) => `${disk.label}: ${disk.usagePercent !== null ? `${disk.usagePercent.toFixed(1)}%` : 'n/a'}`)
              .join(' · ')}
      </p>
      <div className="min-h-0 flex-1">
        <EChartWidget option={option} testId={`widget-chart-${info.id}`} />
      </div>
    </div>
  );
}

/** Resolve the widget body for a placed widget type (011 section 10). */
export function widgetBodyFor(widgetType: string): typeof CpuWidgetBody | null {
  if (widgetType === 'metrics.cpu') return CpuWidgetBody;
  if (widgetType === 'metrics.ram') return RamWidgetBody;
  if (widgetType === 'metrics.disk') return DiskWidgetBody;
  // Installed marketplace widget packages register their renderers at
  // install time (016 Phase 11 / 014 section 29).
  return marketplaceWidgetBodyFor(widgetType);
}

function cpuOption(series: readonly number[]): EChartsCoreOption {
  const palette = resolveChartPalette();
  return {
    backgroundColor: 'transparent',
    grid: { left: 6, right: 6, top: 6, bottom: 6, containLabel: false },
    tooltip: {
      trigger: 'axis',
      formatter: (params: unknown) => {
        const point = Array.isArray(params) ? params[0] : params;
        return point && typeof point === 'object' && 'value' in point
          ? `CPU ${Number((point as { value: number }).value).toFixed(1)}%`
          : '';
      },
    },
    xAxis: { type: 'category', show: false, data: series.map((_, index) => index) },
    yAxis: { type: 'value', min: 0, max: 100, show: false },
    series: [
      {
        type: 'line',
        data: series.length > 0 ? series : [0],
        smooth: true,
        showSymbol: false,
        lineStyle: { color: palette.primary, width: 2 },
        areaStyle: { color: palette.primary, opacity: 0.18 },
      },
    ],
  };
}

function ramOption(series: readonly number[]): EChartsCoreOption {
  const palette = resolveChartPalette();
  return {
    backgroundColor: 'transparent',
    grid: { left: 6, right: 6, top: 6, bottom: 6, containLabel: false },
    tooltip: {
      trigger: 'axis',
      formatter: (params: unknown) => {
        const point = Array.isArray(params) ? params[0] : params;
        return point && typeof point === 'object' && 'value' in point
          ? `RAM ${formatMb(Number((point as { value: number }).value))}`
          : '';
      },
    },
    xAxis: { type: 'category', show: false, data: series.map((_, index) => index) },
    yAxis: { type: 'value', show: false, min: 0 },
    series: [
      {
        type: 'line',
        data: series.length > 0 ? series : [0],
        smooth: true,
        showSymbol: false,
        lineStyle: { color: palette.primary, width: 2 },
        areaStyle: { color: palette.primary, opacity: 0.18 },
      },
    ],
  };
}

function diskOption(disks: readonly { label: string; usagePercent: number | null }[]): EChartsCoreOption {
  const palette = resolveChartPalette();
  return {
    backgroundColor: 'transparent',
    grid: { left: 6, right: 6, top: 6, bottom: 18, containLabel: false },
    tooltip: { trigger: 'axis' },
    xAxis: {
      type: 'category',
      data: disks.length > 0 ? disks.map((disk) => disk.label) : ['No volume'],
      axisLabel: { color: palette.muted, fontSize: 9, interval: 0 },
      axisLine: { show: false },
      axisTick: { show: false },
    },
    yAxis: { type: 'value', min: 0, max: 100, show: false },
    series: [
      {
        type: 'bar',
        data: disks.length > 0 ? disks.map((disk) => disk.usagePercent ?? 0) : [0],
        barMaxWidth: 26,
        itemStyle: { color: palette.primary, borderRadius: [3, 3, 0, 0] },
      },
    ],
  };
}

function formatMb(value: number): string {
  return value >= 1024 ? `${(value / 1024).toFixed(1)} GB` : `${Math.round(value)} MB`;
}
