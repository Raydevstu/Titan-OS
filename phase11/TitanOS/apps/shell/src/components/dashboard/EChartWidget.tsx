/**
 * EChartWidget - the Apache ECharts binding for dashboard widgets
 * (011 section 11: Apache ECharts is the TitanOS chart library).
 *
 * One ECharts instance per widget card: initialized with the SVG
 * renderer (crisp in both shell themes and renderable in every
 * runtime the shell boots in), re-optioned whenever the widget's
 * refresh policy produces new data, resized with its card through a
 * ResizeObserver and disposed with the card (011 section 18 destroy).
 * Widget charts inherit the shell theme by resolving the CSS custom
 * properties into the option palette (011 section 37).
 */
import { useEffect, useRef, useState } from 'react';
import * as echarts from 'echarts/core';
import { BarChart, GaugeChart, LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import type { EChartsCoreOption } from 'echarts/core';

// GaugeChart ships with Phase 11: marketplace widget packages may
// install gauge widgets (014 section 29).
echarts.use([LineChart, BarChart, GaugeChart, GridComponent, TooltipComponent, SVGRenderer]);

/** Shell theme palette resolved from CSS custom properties (011 section 37). */
export interface ChartPalette {
  readonly foreground: string;
  readonly muted: string;
  readonly primary: string;
  readonly grid: string;
}

const FALLBACK_PALETTE: ChartPalette = {
  foreground: '#f8fafc',
  muted: '#94a3b8',
  primary: '#6366f1',
  grid: 'rgba(148, 163, 184, 0.2)',
};

/** Read the active theme's chart palette from the document root. */
export function resolveChartPalette(): ChartPalette {
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') {
    return FALLBACK_PALETTE;
  }
  const styles = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string): string => {
    const value = styles.getPropertyValue(name).trim();
    return value.length > 0 ? value : fallback;
  };
  return {
    foreground: read('--foreground', FALLBACK_PALETTE.foreground),
    muted: read('--muted-foreground', FALLBACK_PALETTE.muted),
    primary: read('--primary', FALLBACK_PALETTE.primary),
    grid: read('--border', FALLBACK_PALETTE.grid),
  };
}

export function EChartWidget({
  option,
  testId,
  className = 'h-full w-full',
}: {
  option: EChartsCoreOption;
  testId: string;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    try {
      const chart = echarts.init(element, undefined, { renderer: 'svg' });
      chart.setOption(option);
      chartRef.current = chart;
      setFailure(null);
    } catch (error) {
      // The chart runtime failed (headless test run, blocked API): the
      // widget still renders its numbers and text honestly.
      setFailure(error instanceof Error ? error.message : String(error));
      chartRef.current = null;
    }
    return () => {
      chartRef.current?.dispose();
      chartRef.current = null;
    };
    // Initialize exactly once per mounted card.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-option the chart whenever the widget's refresh tick produced new data.
  useEffect(() => {
    try {
      chartRef.current?.setOption(option, { notMerge: true });
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    }
  }, [option]);

  // Grow and shrink with the card (grid spans change, 011 section 21).
  useEffect(() => {
    const element = containerRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      chartRef.current?.resize();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={containerRef}
      data-testid={testId}
      role="img"
      aria-label="widget chart"
      className={className}
    >
      {failure !== null ? (
        <p className="p-2 text-[11px] text-muted-foreground" data-testid={`${testId}-fallback`}>
          Chart renderer unavailable in this runtime; live numbers shown above.
        </p>
      ) : null}
    </div>
  );
}
