import { useMemo } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import type { TitanWidgetAsset, WidgetInstanceInfo } from '@titan/types';
import { useMonitoringStore } from '../../stores/monitoring-store';
import { EChartWidget, resolveChartPalette } from './EChartWidget';

/**
 * Marketplace widget bodies (016 Phase 11 / 014 section 29: Widget
 * Marketplace). A widget package registers its asset (metric + chart
 * kind + refresh policy) through the marketplace service; the asset
 * data lives in this module-level registry so the dashboard renderer
 * resolves installed marketplace widget types without importing the
 * service (006 layering: view components never import services
 * directly - the service registers data here at install time).
 */

const installedAssets = new Map<string, TitanWidgetAsset>();

/** Register an installed widget package's asset (service install path). */
export function registerMarketplaceWidgetAsset(asset: TitanWidgetAsset): void {
  installedAssets.set(asset.type, asset);
}

/** Drop a widget package registration (uninstall path). */
export function unregisterMarketplaceWidgetAsset(widgetType: string): void {
  installedAssets.delete(widgetType);
}

/** Test seam: drop every widget package registration. */
export function clearMarketplaceWidgetAssets(): void {
  installedAssets.clear();
}

/** The installed asset behind a widget type, or null. */
export function getMarketplaceWidgetAsset(widgetType: string): TitanWidgetAsset | null {
  return installedAssets.get(widgetType) ?? null;
}

/** The renderer lookup the dashboard's widgetBodyFor consults. */
export function marketplaceWidgetBodyFor(
  widgetType: string,
): (({ info }: { info: WidgetInstanceInfo }) => React.ReactElement) | null {
  const asset = installedAssets.get(widgetType);
  if (!asset) return null;
  return function MarketplaceWidget({ info }: { info: WidgetInstanceInfo }) {
    return <MarketplaceWidgetBody info={info} asset={asset} />;
  };
}

/** One live marketplace widget: a gauge or line chart over a metric stream. */
function MarketplaceWidgetBody({ info, asset }: { info: WidgetInstanceInfo; asset: TitanWidgetAsset }) {
  // Policy-gated pull: recompute when this instance ticked (011 section 27).
  const tick = info.refreshCount;
  const snapshot = useMemo(() => {
    const { latest, cpuSeries, ramSeries } = useMonitoringStore.getState();
    return {
      latest,
      series: asset.metric === 'cpu' ? [...cpuSeries] : [...ramSeries],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, asset.metric]);

  const current = useMemo(() => {
    const { latest } = snapshot;
    if (asset.metric === 'cpu') return latest?.cpu.usagePercent ?? null;
    if (asset.metric === 'ram') {
      const memory = latest?.memory;
      if (!memory || memory.usageMb === null) return null;
      return memory.usageMb / 1024;
    }
    const disk = snapshot.latest?.disks[0];
    return disk?.usagePercent ?? null;
  }, [snapshot, asset.metric]);

  const option = useMemo<EChartsCoreOption>(
    () => (asset.chart === 'gauge' ? gaugeOption(current, asset) : lineOption(snapshot.series)),
    [current, snapshot, asset],
  );

  return (
    <div className="flex h-full flex-col gap-1.5" data-testid={`widget-body-${asset.type}`}>
      <p className="text-2xl font-semibold tabular-nums" data-testid={`widget-value-${asset.type}`}>
        {current !== null ? formatValue(current, asset) : '--'}
      </p>
      <div className="min-h-0 flex-1">
        <EChartWidget option={option} testId={`widget-chart-${asset.type}`} />
      </div>
    </div>
  );
}

function formatValue(value: number, asset: TitanWidgetAsset): string {
  if (asset.metric === 'ram') return `${value.toFixed(1)} GB`;
  return `${value.toFixed(1)}%`;
}

function gaugeOption(value: number | null, asset: TitanWidgetAsset): EChartsCoreOption {
  const palette = resolveChartPalette();
  return {
    backgroundColor: 'transparent',
    series: [
      {
        type: 'gauge',
        startAngle: 210,
        endAngle: -30,
        min: 0,
        max: asset.metric === 'ram' ? 32 : 100,
        progress: { show: true, width: 10 },
        axisLine: { lineStyle: { width: 10, color: [[1, palette.grid]] } },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { show: false },
        pointer: { show: false },
        anchor: { show: false },
        detail: {
          valueAnimation: false,
          offsetCenter: [0, '15%'],
          formatter: () => (value === null ? '--' : formatValue(value, asset)),
          color: palette.foreground,
          fontSize: 22,
          fontWeight: 600,
        },
        data: [{ value: value ?? 0 }],
      },
    ],
  };
}

function lineOption(series: readonly number[]): EChartsCoreOption {
  const palette = resolveChartPalette();
  return {
    backgroundColor: 'transparent',
    grid: { left: 6, right: 6, top: 6, bottom: 6, containLabel: false },
    xAxis: { type: 'category', show: false, boundaryGap: false },
    yAxis: { type: 'value', show: false, min: 0 },
    series: [
      {
        type: 'line',
        data: [...series],
        showSymbol: false,
        smooth: true,
        lineStyle: { width: 2 },
        areaStyle: { opacity: 0.18 },
      },
    ],
    color: [palette.primary],
  };
}
