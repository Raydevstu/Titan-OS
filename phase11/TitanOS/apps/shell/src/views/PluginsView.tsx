import { useCallback, useEffect, useState } from 'react';
import type { InstalledPluginSummary } from '@titan/sdk';
import { Badge, Button, Panel, PanelHeader } from '@titan/ui';
import { getPluginService } from '../services/plugin-service';

/**
 * PluginsView - the plugin manager surface (Phase 4, 003 sections 8-9,
 * 22): install, load, unload, disable and uninstall plugins, inspect
 * granted permissions, trust level and live sandbox metrics.
 */
export function PluginsView() {
  const service = getPluginService();
  const [plugins, setPlugins] = useState<readonly InstalledPluginSummary[]>(() =>
    service ? service.list() : [],
  );
  const [sourceIds, setSourceIds] = useState<readonly string[]>(() =>
    service ? service.sources()[0]?.pluginIds ?? [] : [],
  );
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = useCallback(() => {
    const current = getPluginService();
    if (!current) return;
    setPlugins(current.list());
    setSourceIds(current.sources()[0]?.pluginIds ?? []);
  }, []);

  useEffect(() => {
    if (!service) return;
    refresh();
    return service.registry.onChange(() => refresh());
  }, [service, refresh]);

  if (!service) {
    return (
      <div className="scrollbar-thin h-full w-full overflow-y-auto p-5">
        <Panel>
          <PanelHeader
            title="Plugin framework starting"
            description="The plugin manager initializes during the plugins boot stage."
          />
        </Panel>
      </div>
    );
  }

  const run = async (operation: string, pluginId: string): Promise<void> => {
    const target = getPluginService();
    if (!target) return;
    setBusy(`${operation}:${pluginId}`);
    try {
      // One call per lifecycle move (003 sections 8-9).
      if (operation === 'install') await target.install(pluginId);
      else if (operation === 'load') await target.load(pluginId);
      else if (operation === 'unload') await target.unload(pluginId);
      else if (operation === 'enable') await target.enable(pluginId);
      else if (operation === 'disable') await target.disable(pluginId);
      else if (operation === 'uninstall') await target.uninstall(pluginId);
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const installedIds = new Set(plugins.map((plugin) => plugin.id));
  const installable = sourceIds.filter((id) => !installedIds.has(id));

  return (
    <div className="scrollbar-thin h-full w-full overflow-y-auto p-5">
      <div className="mx-auto flex max-w-3xl flex-col gap-4">
        <header>
          <h1 className="text-lg font-semibold tracking-tight">Plugins</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Every app, widget and agent is a plugin. Install, load and unload plugins;
            permissions are enforced by the sandbox on every TitanAPI call.
          </p>
        </header>

        {plugins.length === 0 ? (
          <Panel>
            <PanelHeader
              title="No plugins installed"
              description="Install a bundled plugin below to extend the workspace."
            />
          </Panel>
        ) : (
          <div className="flex flex-col gap-3">
            {plugins.map((plugin) => (
              <PluginCard
                key={plugin.id}
                plugin={plugin}
                busy={busy}
                onRun={run}
              />
            ))}
          </div>
        )}

        <Panel>
          <PanelHeader
            title="Bundled source"
            description="Plugins shipped with this build, discovered from the plugins directory"
          />
          <div className="flex flex-col gap-2 px-4 py-3">
            {installable.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Every bundled plugin is installed.
              </p>
            ) : (
              installable.map((pluginId) => (
                <div key={pluginId} className="flex items-center justify-between gap-3">
                  <span className="font-mono text-xs text-foreground">{pluginId}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy !== null}
                    onClick={() => run('install', pluginId)}
                  >
                    Install
                  </Button>
                </div>
              ))
            )}
          </div>
        </Panel>

        <Panel>
          <PanelHeader
            title="How the sandbox works"
            description="003-Plugin-SDK-Spec sections 15-21"
          />
          <ul className="list-inside list-disc space-y-1 px-4 py-3 text-xs text-muted-foreground">
            <li>Plugins receive a permission-gated TitanAPI facade, never raw services.</li>
            <li>Event-bus subscriptions are capped; publishes are metered per plugin.</li>
            <li>A crashing hook marks the plugin failed - the shell keeps running.</li>
            <li>Cross-plugin communication flows through the event bus only.</li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}

const STATE_BADGE: Readonly<
  Record<InstalledPluginSummary['state'], 'success' | 'secondary' | 'outline' | 'warning' | 'destructive'>
> = {
  active: 'success',
  loaded: 'secondary',
  installed: 'secondary',
  disabled: 'outline',
  failed: 'destructive',
  unloaded: 'warning',
};

function PluginCard({
  plugin,
  busy,
  onRun,
}: {
  plugin: InstalledPluginSummary;
  busy: string | null;
  onRun: (operation: string, pluginId: string) => Promise<void>;
}) {
  const disabled = busy !== null;
  const trustBadge =
    plugin.trust === 'official' ? (
      <Badge variant="default">official</Badge>
    ) : (
      <Badge variant="warning">{plugin.trust}</Badge>
    );

  return (
    <Panel data-plugin-id={plugin.id} className="flex flex-col gap-3 p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
            {plugin.name}
            <span className="text-[10px] font-normal text-muted-foreground">
              v{plugin.version}
            </span>
            <Badge variant={STATE_BADGE[plugin.state]}>{plugin.state}</Badge>
            {trustBadge}
            <Badge variant="outline">{plugin.category}</Badge>
          </p>
          <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">{plugin.id}</p>
          <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
            {plugin.description}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {plugin.permissions.length === 0 ? (
          <Badge variant="outline">no permissions</Badge>
        ) : (
          plugin.permissions.map((permission) => (
            <Badge key={permission} variant="secondary">
              {permission}
            </Badge>
          ))
        )}
      </div>

      {plugin.metrics ? (
        <p className="text-[11px] text-muted-foreground">
          Sandbox: {plugin.metrics.invocations} calls · {plugin.metrics.published} events
          published · {plugin.metrics.subscriptions} subscriptions
          {plugin.metrics.errors > 0 ? ` · ${plugin.metrics.errors} errors` : ''}
        </p>
      ) : (
        <p className="text-[11px] text-muted-foreground">Sandbox: not loaded</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {plugin.state === 'unloaded' || plugin.state === 'failed' ? (
          <Button size="sm" disabled={disabled} onClick={() => onRun('install', plugin.id)}>
            {plugin.state === 'failed' ? 'Retry install' : 'Install'}
          </Button>
        ) : null}
        {plugin.state === 'installed' ? (
          <Button size="sm" disabled={disabled} onClick={() => onRun('load', plugin.id)}>
            Load
          </Button>
        ) : null}
        {(plugin.state === 'loaded' || plugin.state === 'active') && (
          <Button size="sm" variant="outline" disabled={disabled} onClick={() => onRun('unload', plugin.id)}>
            Unload
          </Button>
        )}
        {plugin.state !== 'disabled' ? (
          <Button size="sm" variant="outline" disabled={disabled} onClick={() => onRun('disable', plugin.id)}>
            Disable
          </Button>
        ) : (
          <Button size="sm" variant="outline" disabled={disabled} onClick={() => onRun('enable', plugin.id)}>
            Enable
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          disabled={disabled}
          className="ml-auto text-destructive hover:text-destructive"
          onClick={() => onRun('uninstall', plugin.id)}
        >
          Uninstall
        </Button>
      </div>
    </Panel>
  );
}
