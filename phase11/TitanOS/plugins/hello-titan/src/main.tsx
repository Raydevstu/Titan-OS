/**
 * Hello Titan - the Phase 4 example plugin (016 verification:
 * "Example Plugin Loads").
 *
 * The entry module declares app metadata, a React view and lifecycle
 * hooks. The plugin loader validates this module structurally, runs
 * every hook inside the sandbox and registers the view as a real
 * application in the App Catalog - the same registry the system apps
 * use, no privileged access (003 section 34).
 *
 * Imports are intentionally relative: a plugin directory is not a
 * workspace package, so the authoring SDK is referenced directly.
 */
import { useState } from 'react';
import { definePlugin } from '../../../packages/sdk/src/plugin-authoring';

interface Greeting {
  readonly at: number;
  readonly message: string;
}

const GREETINGS = [
  'Hello, Titan.',
  'The platform is extensible.',
  'Every app is a plugin.',
  'Sandboxed and metered.',
  'Event bus only, please.',
];

let activations = 0;
let lastBootVersion: string | null = null;
const events: Greeting[] = [];

function remember(message: string): Greeting {
  const greeting: Greeting = { at: Date.now(), message };
  events.unshift(greeting);
  if (events.length > 5) events.pop();
  return greeting;
}

export default definePlugin({
  app: {
    name: 'Hello Titan',
    description:
      'Example plugin loaded through the Phase 4 framework: sandboxed, permission-gated and metered.',
    icon: 'puzzle',
  },
  component: HelloTitanView,
  onLoad(context) {
    lastBootVersion = context.api.shell.getVersion();
    context.logger.info('Hello Titan loaded', { pluginId: context.pluginId });
  },
  onActivate(context) {
    activations += 1;
    remember(`Activated on TitanOS ${context.api.shell.getVersion()} (run #${activations}).`);
  },
  onDeactivate() {
    remember('Deactivated; the sandbox keeps the metrics.');
  },
  onUnload() {
    remember('Unloaded. Thanks for trying the plugin framework.');
  },
});

function HelloTitanView() {
  const [greeting, setGreeting] = useState<Greeting>(
    () => events[0] ?? { at: Date.now(), message: 'Hello, Titan.' },
  );

  return (
    <div className="scrollbar-thin h-full w-full overflow-y-auto p-5">
      <div className="mx-auto flex max-w-2xl flex-col gap-4">
        <header>
          <h1 className="text-lg font-semibold tracking-tight">{greeting.message}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            This view is served by a plugin, not the shell build: manifest validation, sandbox,
            permission grants and lifecycle hooks all ran to get here (003-Plugin-SDK-Spec).
          </p>
        </header>

        <dl className="grid grid-cols-2 gap-3 text-xs">
          <div className="rounded-lg border border-border bg-card p-3">
            <dt className="text-muted-foreground">Plugin id</dt>
            <dd className="mt-1 font-mono">titan.hello-titan</dd>
          </div>
          <div className="rounded-lg border border-border bg-card p-3">
            <dt className="text-muted-foreground">Loaded on TitanOS</dt>
            <dd className="mt-1 font-mono">{lastBootVersion ?? 'unknown'}</dd>
          </div>
          <div className="rounded-lg border border-border bg-card p-3">
            <dt className="text-muted-foreground">Activations</dt>
            <dd className="mt-1 font-mono">{activations}</dd>
          </div>
          <div className="rounded-lg border border-border bg-card p-3">
            <dt className="text-muted-foreground">Granted permission</dt>
            <dd className="mt-1 font-mono">notes.read</dd>
          </div>
        </dl>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setGreeting(remember(GREETINGS[Math.floor(Math.random() * GREETINGS.length)]!))}
            className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Say hello again
          </button>
        </div>

        {events.length > 1 ? (
          <div className="rounded-lg border border-border bg-card p-3">
            <p className="text-xs font-medium">Recent plugin events</p>
            <ul className="mt-1.5 space-y-1">
              {events.map((entry) => (
                <li key={entry.at} className="font-mono text-[11px] text-muted-foreground">
                  {entry.message}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}
