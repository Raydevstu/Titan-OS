import { useState } from 'react';
import { Activity, Bell, Cpu, Database, HardDrive, MemoryStick, Moon, Sun } from 'lucide-react';
import type { DatabaseHealthPayload, LiveMetrics, PanelNode, SystemMetricsSnapshot } from '@titan/types';
import { usePluginStore, useShellStore, useWindowStore } from '@titan/state';
import { useTheme } from '../../providers/theme-provider';
import { useWorkspace } from '../../providers/workspace-provider';
import { useNotificationStore } from '../../stores/notification-store';
import { useLayoutStore } from '../../stores/layout-store';
import { useClock } from '../../hooks/use-clock';
import { useEventSubscription } from '../../providers/event-provider';
import { getDatabaseHealthSnapshot } from '../../services/database-service';

/**
 * StatusBar - global health visibility (002 section 16 / 008 section 22).
 * Shows workspace, runtime, open tabs, plugin count, notifications, theme
 * toggle and clock. CPU/RAM slots stream live from the Phase 5 monitoring
 * pipeline events.
 */
export function StatusBar() {
  const mode = useShellStore((state) => state.mode);
  const appCount = usePluginStore((state) => state.apps.length);
  const root = useWindowStore((state) => state.root);
  const { current } = useWorkspace();
  const { resolved, toggle } = useTheme();
  const unread = useNotificationStore((state) => state.notifications.filter((n) => !n.read).length);
  const setNotificationsOpen = useLayoutStore((state) => state.setNotificationsOpen);
  const clock = useClock();
  const metrics = useLiveMetrics();
  const dbHealth = useDatabaseHealth();

  const totalTabs = countEmbeddedTabs(root);

  return (
    <footer
      role="status"
      aria-label="Status bar"
      className="flex h-7 shrink-0 items-center gap-3 border-t border-border bg-card px-3 text-[11px] text-muted-foreground"
    >
      <span className="flex items-center gap-1.5 font-medium text-foreground/80">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
        {current?.name ?? 'No workspace'}
      </span>
      <span className="hidden sm:inline">{mode === 'desktop' ? 'Desktop runtime' : 'Web runtime'}</span>
      <span className="hidden md:inline">
        {totalTabs} tab{totalTabs === 1 ? '' : 's'} open
      </span>
      <span className="hidden md:inline">
        {appCount} app{appCount === 1 ? '' : 's'} registered
      </span>

      <div className="ml-auto flex items-center gap-3">
        {metrics ? (
          <span className="flex items-center gap-3" data-testid="status-metrics">
            <span className="flex items-center gap-1" title="CPU usage (monitoring stream)">
              <Cpu size={11} /> {metrics.cpu !== null ? `${metrics.cpu.toFixed(0)}%` : '--'}
            </span>
            <span className="flex items-center gap-1" title="Memory usage">
              <MemoryStick size={11} /> {metrics.ramMb !== null ? `${Math.round(metrics.ramMb)} MB` : '--'}
            </span>
          </span>
        ) : null}
        {metrics ? null : (
          <span
            className="hidden items-center gap-1 lg:flex"
            title="Monitoring pipeline is starting"
          >
            <Activity size={11} className="text-muted-foreground/50" />
            <HardDrive size={11} className="text-muted-foreground/50" />
          </span>
        )}
        {dbHealth ? (
          <span
            data-testid="status-database"
            className="flex items-center gap-1"
            title={`SQLite ${dbHealth.migrations ?? ''} - ${dbHealth.status} (${dbHealth.tookMs} ms)${dbHealth.encrypted ? ', encrypted' : ''}`}
          >
            <Database size={11} />
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                dbHealth.status === 'healthy'
                  ? 'bg-emerald-500'
                  : dbHealth.status === 'degraded'
                    ? 'bg-amber-500'
                    : 'bg-red-500'
              }`}
            />
          </span>
        ) : null}
        <button
          type="button"
          aria-label={`Notifications, ${unread} unread`}
          onClick={() => setNotificationsOpen(true)}
          className="flex items-center gap-1 transition-colors hover:text-foreground"
        >
          <Bell size={11} />
          {unread > 0 ? <span className="font-medium text-foreground">{unread}</span> : '0'}
        </button>
        <button
          type="button"
          aria-label="Toggle theme"
          onClick={toggle}
          className="transition-colors hover:text-foreground"
        >
          {resolved === 'dark' ? <Sun size={11} /> : <Moon size={11} />}
        </button>
        <time dateTime={clock.time.toISOString()} className="tabular-nums">
          {clock.label}
        </time>
      </div>
    </footer>
  );
}

/** Live metrics fed by CPU_UPDATED / RAM_UPDATED events (monitoring stream). */
function useLiveMetrics(): LiveMetrics | null {
  const [metrics, setMetrics] = useState<LiveMetrics | null>(null);

  useEventSubscription<SystemMetricsSnapshot>('CPU_UPDATED', (event) => {
    setMetrics((current) => ({
      cpu: event.payload.cpuUsage,
      ramMb: current?.ramMb ?? null,
      ramTotalMb: current?.ramTotalMb ?? null,
      updatedAt: event.timestamp,
    }));
  });

  useEventSubscription<{ usageMb: number; totalMb: number }>('RAM_UPDATED', (event) => {
    setMetrics((current) => ({
      cpu: current?.cpu ?? null,
      ramMb: event.payload.usageMb,
      ramTotalMb: event.payload.totalMb,
      updatedAt: event.timestamp,
    }));
  });

  return metrics;
}

function countEmbeddedTabs(node: PanelNode): number {
  if (node.type === 'pane') return node.tabs.length;
  return node.children.reduce((sum, child) => sum + countEmbeddedTabs(child), 0);
}

/**
 * Database health fed by the DATABASE_HEALTH event (Phase 3 persistence
 * layer). Boot publishes the first report before this component mounts,
 * so the hook seeds from the cached snapshot and then tracks the event.
 */
function useDatabaseHealth(): DatabaseHealthPayload | null {
  const [health, setHealth] = useState<DatabaseHealthPayload | null>(() =>
    getDatabaseHealthSnapshot(),
  );

  useEventSubscription<DatabaseHealthPayload>('DATABASE_HEALTH', (event) => {
    setHealth(event.payload);
  });

  return health;
}
