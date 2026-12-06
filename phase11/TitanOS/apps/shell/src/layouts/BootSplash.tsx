import { Spinner } from '@titan/ui';
import type { BootStage } from '@titan/state';

const STAGE_LABELS: Readonly<Record<BootStage, string>> = {
  idle: 'Starting',
  runtime: 'Initializing runtime',
  logging: 'Starting logging',
  database: 'Opening database',
  settings: 'Loading settings',
  'event-bus': 'Starting event bus',
  apps: 'Registering applications',
  plugins: 'Loading plugins',
  monitoring: 'Starting monitoring',
  dashboards: 'Loading dashboards',
  productivity: 'Loading notes',
  memory: 'Starting memory engine',
  projects: 'Loading projects',
  agents: 'Starting agent system',
  marketplace: 'Opening marketplace',
  workspace: 'Loading workspace',
  session: 'Restoring session',
  ready: 'Ready',
  failed: 'Startup failed',
};

/** Boot progress surface shown until the shell reaches the ready state. */
export function BootSplash({ stage, status }: { stage: BootStage; status: string }) {
  const failed = stage === 'failed';
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-4 bg-background text-foreground">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-2xl font-bold text-primary-foreground">
        T
      </div>
      <div className="text-center">
        <h1 className="text-lg font-semibold tracking-tight">TitanOS Workspace</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {failed ? status : STAGE_LABELS[stage]}
        </p>
      </div>
      {failed ? null : <Spinner className="h-5 w-5" />}
    </div>
  );
}
