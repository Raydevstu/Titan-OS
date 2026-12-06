import { useEffect, useMemo, useState } from 'react';
import { Activity, AppWindow, Command, Layers, Keyboard } from 'lucide-react';
import { usePluginStore, useShellStore, useWindowStore } from '@titan/state';
import { Badge, Kbd, Panel, PanelHeader } from '@titan/ui';
import { useAllEvents } from '../providers/event-provider';
import { getEventBus } from '@titan/core-event-bus';
import { useTheme } from '../providers/theme-provider';
import { useWorkspace } from '../providers/workspace-provider';
import { windowService } from '../services/window-service';

/**
 * WelcomeView - TitanOS overview with live runtime status, event bus
 * telemetry and quick actions (the shell's home app).
 */
export function WelcomeView() {
  const version = useShellStore((state) => state.version);
  const mode = useShellStore((state) => state.mode);
  const status = useShellStore((state) => state.status);
  const startupTime = useShellStore((state) => state.startupTime);
  const appCount = usePluginStore((state) => state.apps.length);
  const tabCount = useWindowStore((state) => state.totalTabs());
  const { current } = useWorkspace();
  const { resolved, setMode } = useTheme();

  const [eventCount, setEventCount] = useState(0);
  const [topEvents, setTopEvents] = useState<Array<{ type: string; count: number }>>([]);

  useAllEvents(() => {
    setEventCount((count) => count + 1);
  });

  useEffect(() => {
    // Snapshot the most frequent event types every 2s.
    const timer = setInterval(() => {
      setTopEvents(computeTopEvents());
    }, 2_000);
    return () => clearInterval(timer);
  }, []);

  const uptimeLabel = useMemo(() => formatUptime(startupTime), [startupTime]);

  return (
    <div className="scrollbar-thin h-full w-full overflow-y-auto p-5">
      <div className="mx-auto flex max-w-3xl flex-col gap-4">
        <header className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-2xl font-bold text-primary-foreground">
            T
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Welcome to TitanOS</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Workspace “{current?.name ?? '—'}” · v{version} · {mode === 'desktop' ? 'Desktop' : 'Web'} runtime
            </p>
          </div>
        </header>

        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Runtime status" value={status} icon={<Activity size={14} />} />
          <Stat label="Uptime" value={uptimeLabel} icon={<AppWindow size={14} />} />
          <Stat label="Registered apps" value={String(appCount)} icon={<Layers size={14} />} />
          <Stat label="Open tabs" value={String(tabCount)} icon={<Command size={14} />} />
        </section>

        <div className="grid gap-4 md:grid-cols-2">
          <Panel>
            <PanelHeader title="Event bus telemetry" description="Live from the Titan event bus" trailing={<Badge>Live</Badge>} />
            <div className="px-4 py-3 text-xs text-muted-foreground">
              <p className="flex items-center justify-between py-1">
                <span>Events observed this session</span>
                <span className="font-semibold tabular-nums text-foreground">{eventCount}</span>
              </p>
              {topEvents.map((entry) => (
                <p key={entry.type} className="flex items-center justify-between py-0.5">
                  <span className="font-mono text-[10px]">{entry.type}</span>
                  <span className="tabular-nums">{entry.count}</span>
                </p>
              ))}
              {topEvents.length === 0 ? <p className="pt-1">No events recorded yet.</p> : null}
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="Quick actions" description="Common shell operations" />
            <div className="flex flex-col gap-2 px-4 py-3">
              <ActionButton label="Open Workspace Manager" onClick={() => windowService.openOrFocus('titan.workspaces')} />
              <ActionButton label="Open App Catalog" onClick={() => windowService.openOrFocus('titan.app-catalog')} />
              <ActionButton label="Open Settings" onClick={() => windowService.openOrFocus('titan.settings')} />
              <ActionButton
                label={`Switch to ${resolved === 'dark' ? 'light' : 'dark'} theme`}
                onClick={() => setMode(resolved === 'dark' ? 'light' : 'dark')}
              />
            </div>
          </Panel>
        </div>

        <Panel>
          <PanelHeader title="Keyboard shortcuts" description="Global shortcuts (002-Core-Shell-Spec)" trailing={<Keyboard size={14} className="text-muted-foreground" />} />
          <div className="grid gap-x-6 gap-y-2 px-4 py-3 text-xs sm:grid-cols-2">
            <ShortcutRow keys={['Ctrl', 'Shift', 'P']} label="Command palette" />
            <ShortcutRow keys={['Ctrl', 'K']} label="Global search" />
            <ShortcutRow keys={['Ctrl', 'B']} label="Toggle sidebar" />
            <ShortcutRow keys={['Ctrl', 'W']} label="Close active tab" />
            <ShortcutRow keys={['Ctrl', 'Shift', 'N']} label="New workspace" />
            <ShortcutRow keys={['Ctrl', 'Tab']} label="Next app (desktop runtime)" />
          </div>
        </Panel>

        <p className="pb-2 text-center text-[11px] text-muted-foreground">
          Core Shell Runtime · Persistence Layer · Plugin Framework · Monitoring Platform · Dashboard
          Platform · Productivity Apps (Notepad, Sticky Notes) · Memory Engine (knowledge graph,
          semantic search) · Project Engine (Kanban, roadmap, milestones). The agent system arrives
          in phase 10 of the MVP roadmap.
        </p>
      </div>
    </div>
  );
}

function Stat({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        {icon}
        {label}
      </p>
      <p className="mt-1 truncate text-sm font-semibold capitalize text-foreground">{value}</p>
    </div>
  );
}

function ActionButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-xs font-medium text-foreground/85 transition-colors hover:border-ring hover:bg-accent"
    >
      {label}
      <span aria-hidden>→</span>
    </button>
  );
}

function ShortcutRow({ keys, label }: { keys: string[]; label: string }) {
  return (
    <p className="flex items-center justify-between gap-3 text-muted-foreground">
      <span>{label}</span>
      <span className="flex items-center gap-1">
        {keys.map((key) => (
          <Kbd key={key}>{key}</Kbd>
        ))}
      </span>
    </p>
  );
}

function computeTopEvents(): Array<{ type: string; count: number }> {
  const tally = new Map<string, number>();
  for (const event of getEventBus().replay(500)) {
    tally.set(event.type, (tally.get(event.type) ?? 0) + 1);
  }
  return [...tally.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([type, count]) => ({ type, count }));
}

function formatUptime(startupTime: number): string {
  if (startupTime === 0) return '—';
  const seconds = Math.max(0, Math.floor((Date.now() - startupTime) / 1000));
  const minutes = Math.floor(seconds / 60);
  if (minutes === 0) return `${seconds}s`;
  return `${minutes}m ${seconds % 60}s`;
}
