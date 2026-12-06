import { Monitor, Moon, Sun } from 'lucide-react';
import type { ThemeMode } from '@titan/types';
import { useSettingsStore } from '@titan/state';
import { Badge, Button, Panel, PanelHeader } from '@titan/ui';
import { useTheme } from '../providers/theme-provider';
import { useLayoutStore } from '../stores/layout-store';
import { notificationService } from '../services/notification-service';

const THEME_MODES: ReadonlyArray<{ id: ThemeMode; label: string; icon: typeof Sun }> = [
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'system', label: 'System', icon: Monitor },
];

/**
 * SettingsView - shell preferences: theme, chrome defaults, session
 * controls (002 section 7 Settings / 008 section 23).
 */
export function SettingsView() {
  const settings = useSettingsStore((state) => state.settings);
  const updateSettings = useSettingsStore((state) => state.updateSettings);
  const resetSettings = useSettingsStore((state) => state.resetSettings);
  const { mode, resolved } = useTheme();
  const dockVisible = useLayoutStore((state) => state.dockVisible);
  const toggleDock = useLayoutStore((state) => state.toggleDock);

  return (
    <div className="scrollbar-thin h-full w-full overflow-y-auto p-5">
      <div className="mx-auto flex max-w-2xl flex-col gap-4">
        <header>
          <h1 className="text-lg font-semibold tracking-tight">Settings</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Shell preferences persist on this device. Database-backed settings arrive with Phase 3.
          </p>
        </header>

        <Panel>
          <PanelHeader
            title="Appearance"
            description={`Theme mode: ${mode} (resolved: ${resolved})`}
            trailing={<Badge>{resolved}</Badge>}
          />
          <div className="flex items-center gap-2 px-4 py-3">
            {THEME_MODES.map((theme) => {
              const Icon = theme.icon;
              const active = mode === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => updateSettings({ themeMode: theme.id })}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                    active
                      ? 'border-primary/60 bg-primary/10 text-foreground'
                      : 'border-border text-muted-foreground hover:bg-accent'
                  }`}
                >
                  <Icon size={14} />
                  {theme.label}
                </button>
              );
            })}
          </div>
        </Panel>

        <Panel>
          <PanelHeader title="Shell chrome" description="Sidebar and dock behavior" />
          <div className="flex flex-col gap-3 px-4 py-3 text-xs">
            <ToggleRow
              label="Show dock"
              description="Bottom application launcher (002 section 8)"
              checked={dockVisible}
              onChange={toggleDock}
            />
            <ToggleRow
              label="Sidebar starts collapsed"
              description="New sessions open with the 64px sidebar"
              checked={settings.sidebarDefaultCollapsed}
              onChange={(next) => updateSettings({ sidebarDefaultCollapsed: next })}
            />
            <div className="flex items-center justify-between gap-3 py-1">
              <div>
                <p className="font-medium text-foreground">Autosave interval</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Session autosave debounce: {settings.autosaveIntervalMs} ms
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {[250, 500, 1000].map((value) => (
                  <Button
                    key={value}
                    size="sm"
                    variant={settings.autosaveIntervalMs === value ? 'default' : 'outline'}
                    onClick={() => updateSettings({ autosaveIntervalMs: value })}
                  >
                    {value}ms
                  </Button>
                ))}
              </div>
            </div>
          </div>
        </Panel>

        <Panel>
          <PanelHeader title="Session" description="Workspace and notification controls" />
          <div className="flex flex-wrap items-center gap-2 px-4 py-3">
            <Button size="sm" variant="outline" onClick={() => notificationService.markAllRead()}>
              Mark all notifications read
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                notificationService.clear();
              }}
            >
              Clear notifications
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={() => {
                resetSettings();
                notificationService.create({
                  title: 'Settings reset',
                  description: 'Shell settings restored to defaults.',
                  type: 'info',
                  source: 'settings',
                });
              }}
            >
              Reset settings
            </Button>
          </div>
        </Panel>

        <p className="pb-2 text-[11px] text-muted-foreground">
          TitanOS v0.2.0 · Phase 2 Core Shell. Encryption, cloud sync and multi-user settings are
          scheduled for later phases.
        </p>
      </div>
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-1">
      <div>
        <p className="font-medium text-foreground">{label}</p>
        <p className="mt-0.5 text-[11px] text-muted-foreground">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
          checked ? 'bg-primary' : 'bg-muted-foreground/30'
        }`}
      >
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-background shadow transition-all ${
            checked ? 'left-4.5' : 'left-0.5'
          }`}
        />
      </button>
    </div>
  );
}
