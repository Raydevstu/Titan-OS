import { useState } from 'react';
import {
  Cpu,
  Download,
  HardDrive,
  LayoutDashboard,
  MemoryStick,
  Minus,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { RefreshPolicy, WidgetInstanceInfo } from '@titan/types';
import { REFRESH_POLICIES } from '@titan/types';
import { Button, Panel } from '@titan/ui';
import { useDashboardStore } from '../stores/dashboard-store';
import { getDashboardService } from '../services/dashboard-service';
import { widgetBodyFor } from '../components/dashboard/monitoring-widgets';

const WIDGET_ICONS: Record<string, typeof Cpu> = {
  cpu: Cpu,
  'memory-stick': MemoryStick,
  'hard-drive': HardDrive,
};

/**
 * DashboardView - the Dashboard application (011-Dashboard-and-
 * Widget-Engine-Spec; 016 Phase 6): the active dashboard's widget
 * grid on the 12-column layout engine, fed live by the monitoring
 * pipeline. Add / remove / resize / drag widgets, switch refresh
 * policies per widget, create dashboards, export as JSON - layout
 * changes persist through the DashboardStore swap point (SQLite
 * migration 0005), so a reload restores the exact arrangement
 * (011 section 22; 016 acceptance: Widgets Render, Widgets Refresh,
 * Layout Saved).
 */
export function DashboardView() {
  const dashboards = useDashboardStore((state) => state.dashboards);
  const activeDashboardId = useDashboardStore((state) => state.activeDashboardId);
  const widgets = useDashboardStore((state) => state.widgets);
  const widgetTypes = useDashboardStore((state) => state.widgetTypes);
  const loaded = useDashboardStore((state) => state.loaded);
  const error = useDashboardStore((state) => state.error);
  const [pickerOpen, setPickerOpen] = useState(false);

  const service = getDashboardService();
  const active = dashboards.find((entry) => entry.id === activeDashboardId) ?? null;

  if (!service || !loaded || !active) {
    return (
      <div className="scrollbar-thin h-full w-full overflow-y-auto p-5">
        <Panel>
          <p className="px-4 py-3 text-sm text-muted-foreground" data-testid="dashboard-booting">
            The dashboard platform starts during the dashboards boot stage.
          </p>
        </Panel>
      </div>
    );
  }

  const store = useDashboardStore.getState();

  const handleExport = async (): Promise<void> => {
    const json = await service.manager.exportDashboard(active.id);
    if (json === null) return;
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `titanos-dashboard-${active.name.toLowerCase().replace(/\s+/g, '-')}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="scrollbar-thin h-full w-full overflow-y-auto p-5" data-testid="dashboard-view">
      <div className="mx-auto flex max-w-5xl flex-col gap-4">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              <LayoutDashboard size={18} /> Dashboard
            </h1>
            <p className="mt-0.5 text-sm text-muted-foreground" data-testid="dashboard-name">
              {active.name} · {active.widgetCount} widgets · {active.description}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label="Select dashboard"
              data-testid="dashboard-select"
              value={active.id}
              onChange={(event) => {
                void store.selectDashboard(service.manager, service.runtime, event.target.value);
              }}
              className="h-8 max-w-44 truncate rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
            >
              {dashboards.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setPickerOpen((open) => !open)}
              data-testid="add-widget-toggle"
            >
              <Plus size={13} /> Add widget
            </Button>
            <Button size="sm" variant="outline" onClick={() => void handleExport()} data-testid="export-dashboard">
              <Download size={13} /> Export
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void store.createDashboard(service.manager, service.runtime, `Dashboard ${dashboards.length + 1}`)}
              data-testid="create-dashboard"
            >
              New dashboard
            </Button>
          </div>
        </header>

        {error !== null ? (
          <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive" data-testid="dashboard-error">
            {error}
          </p>
        ) : null}

        {pickerOpen ? (
          <Panel className="flex flex-wrap items-center gap-2 p-3" data-testid="add-widget-picker">
            <span className="text-xs font-medium text-muted-foreground">System widgets:</span>
            {widgetTypes.map((descriptor) => (
              <Button
                key={descriptor.type}
                size="sm"
                variant="outline"
                data-testid={`add-widget-${descriptor.type}`}
                onClick={() => {
                  void store.addWidget(service.manager, service.runtime, descriptor.type);
                  setPickerOpen(false);
                }}
              >
                {descriptor.title}
              </Button>
            ))}
            {widgetTypes.length === 0 ? (
              <span className="text-xs text-muted-foreground">No widget types registered.</span>
            ) : null}
          </Panel>
        ) : null}

        {widgets.length === 0 ? (
          <Panel>
            <p className="px-4 py-6 text-center text-sm text-muted-foreground" data-testid="dashboard-empty">
              No widgets on this dashboard yet - open "Add widget" to place the CPU, RAM or Disk monitor.
            </p>
          </Panel>
        ) : (
          <div
            className="grid gap-3"
            style={{
              gridTemplateColumns: 'repeat(12, minmax(0, 1fr))',
              gridAutoRows: 'minmax(150px, auto)',
            }}
          >
            {widgets.map((widget) => (
              <WidgetCard key={widget.id} widget={widget} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function WidgetCard({ widget }: { widget: WidgetInstanceInfo }) {
  const store = useDashboardStore.getState();
  const service = getDashboardService();
  const [dragOver, setDragOver] = useState(false);
  const Body = widgetBodyFor(widget.widgetType);
  const Icon = WIDGET_ICONS[service?.registry.get(widget.widgetType)?.icon ?? 'cpu'] ?? Cpu;

  if (!service) return null;

  const policyLabel = widget.refreshPolicy === 'realtime' ? 'realtime' : widget.refreshPolicy;

  return (
    <Panel
      data-testid={`dashboard-widget-${widget.widgetType}`}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData('text/titan-widget', widget.id);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragOver(false);
        const sourceId = event.dataTransfer.getData('text/titan-widget');
        if (sourceId && sourceId !== widget.id) {
          // Drag-and-drop swaps the two widgets (011 section 21).
          void store.updateWidget(service.manager, service.runtime, sourceId, { targetId: widget.id });
        }
      }}
      className={`flex flex-col gap-2 p-3 ${dragOver ? 'ring-2 ring-ring' : ''}`}
      style={{
        gridColumn: `${widget.position.x + 1} / span ${widget.size.w}`,
        gridRow: `${widget.position.y + 1} / span ${widget.size.h}`,
      }}
    >
      <div className="flex items-center gap-2">
        <Icon size={14} className="shrink-0 text-muted-foreground" />
        <span className="flex-1 truncate text-sm font-medium">{widget.title}</span>
        <select
          aria-label={`Refresh policy for ${widget.title}`}
          data-testid={`widget-policy-${widget.id}`}
          value={widget.refreshPolicy}
          onChange={(event) => {
            void store.updateWidget(service.manager, service.runtime, widget.id, {
              refreshPolicy: event.target.value as RefreshPolicy,
            });
          }}
          className="h-6 rounded-md border border-border bg-background px-1 text-[10px] text-muted-foreground outline-none focus:ring-2 focus:ring-ring"
        >
          {REFRESH_POLICIES.map((policy) => (
            <option key={policy} value={policy}>
              {policy}
            </option>
          ))}
        </select>
        <button
          type="button"
          title="Refresh now"
          aria-label={`Refresh ${widget.title}`}
          data-testid={`widget-refresh-${widget.id}`}
          onClick={() => service.runtime.refresh(widget.id)}
          className="rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
        >
          <RefreshCw size={12} />
        </button>
        <button
          type="button"
          title="Narrow"
          aria-label={`Narrow ${widget.title}`}
          data-testid={`widget-narrow-${widget.id}`}
          onClick={() =>
            void store.updateWidget(service.manager, service.runtime, widget.id, {
              size: { w: Math.max(3, widget.size.w - 3), h: widget.size.h },
            })
          }
          className="rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
        >
          <Minus size={12} />
        </button>
        <button
          type="button"
          title="Widen"
          aria-label={`Widen ${widget.title}`}
          data-testid={`widget-widen-${widget.id}`}
          onClick={() =>
            void store.updateWidget(service.manager, service.runtime, widget.id, {
              size: { w: Math.min(12, widget.size.w + 3), h: widget.size.h },
            })
          }
          className="rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
        >
          <Plus size={12} />
        </button>
        <button
          type="button"
          title="Remove widget"
          aria-label={`Remove ${widget.title}`}
          data-testid={`widget-remove-${widget.id}`}
          onClick={() => void store.removeWidget(service.manager, service.runtime, widget.id)}
          className="rounded p-1 text-muted-foreground transition-colors hover:text-destructive"
        >
          <Trash2 size={12} />
        </button>
      </div>

      <div className="min-h-0 flex-1">
        {widget.state === 'error' ? (
          <p className="text-xs text-destructive" data-testid={`widget-error-${widget.id}`}>
            {widget.error}
          </p>
        ) : Body ? (
          <Body info={widget} />
        ) : (
          <p className="text-xs text-muted-foreground">No body registered for this widget type.</p>
        )}
      </div>

      <footer className="flex items-center justify-between text-[10px] text-muted-foreground">
        <span data-testid={`widget-refreshes-${widget.id}`}>
          {widget.refreshCount} refresh{widget.refreshCount === 1 ? '' : 'es'} · {policyLabel}
        </span>
        <span>
          {widget.lastRefreshAt !== null ? new Date(widget.lastRefreshAt).toLocaleTimeString() : 'not refreshed'}
          {widget.lastRefreshMs !== null ? ` · ${widget.lastRefreshMs} ms` : ''}
        </span>
      </footer>
    </Panel>
  );
}
