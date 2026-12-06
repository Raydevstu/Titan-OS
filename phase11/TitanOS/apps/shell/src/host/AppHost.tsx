import { Component, Suspense, useEffect, type ErrorInfo, type ReactNode } from 'react';
import { usePluginStore } from '@titan/state';
import type { RegisteredApp } from '@titan/types';
import { appLifecycle } from './app-registry';
import { APP_COMPONENTS } from './system-apps';
import { resolveViewComponent } from './view-registry';

interface AppHostProps {
  appId: string;
  /** Optional suspended render (e.g. background tabs can unmount heavy apps later). */
  suspended?: boolean;
}

/**
 * AppHost - renders a registered application inside the shell
 * (002 section 17 / 008 section 17). Enforces the app lifecycle, wraps
 * apps in an error boundary so a crashing app never takes the shell down
 * (003 section 30 crash isolation). System apps resolve through the
 * static APP_COMPONENTS map; plugin apps register their component in
 * the dynamic view registry at load time (003 section 10).
 */
export function AppHost({ appId, suspended = false }: AppHostProps) {
  const app = usePluginStore((state) => state.apps.find((entry) => entry.id === appId));

  useEffect(() => {
    if (!app || suspended) return;
    appLifecycle.transition(appId, 'loaded');
    appLifecycle.transition(appId, 'running');
    return () => {
      appLifecycle.transition(appId, 'suspended');
    };
  }, [app, appId, suspended]);

  if (!app) {
    return <AppHostMessage title="Application not registered" description={`No app with id "${appId}" is installed.`} />;
  }

  const component = APP_COMPONENTS[app.entry] ?? resolveViewComponent(app.entry);
  if (!component) {
    return (
      <AppHostMessage
        title="Application unavailable"
        description={`Entry point "${app.entry}" is not available in this build.`}
      />
    );
  }

  const AppComponent = component;
  return (
    <AppErrorBoundary appId={app.id} appName={app.name}>
      {/* System views are React.lazy chunks; show a lightweight spinner while loading. */}
      <Suspense
        fallback={
          <div className="flex h-full w-full items-center justify-center">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary" />
          </div>
        }
      >
        <AppComponent />
      </Suspense>
    </AppErrorBoundary>
  );
}

/** Crash isolation boundary per app (003 section 30). */
class AppErrorBoundary extends Component<
  { appId: string; appName: string; children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    appLifecycle.transition(this.props.appId, 'crashed');
    // The shell keeps running; the app host surfaces the failure inline.
    console.error(`[app-host] ${this.props.appName} crashed`, error.message, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <AppHostMessage
          title={`${this.props.appName} crashed`}
          description={this.state.error.message}
        />
      );
    }
    return this.props.children;
  }
}

function AppHostMessage({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex h-full w-full items-center justify-center p-6">
      <div className="max-w-md rounded-lg border border-border bg-card p-5 text-center">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        <p className="mt-1.5 break-words text-xs text-muted-foreground">{description}</p>
      </div>
    </div>
  );
}

export type { RegisteredApp };
