import type { AppLifecyclePhase, RegisteredApp } from '@titan/types';
import { usePluginStore } from '@titan/state';

/**
 * AppRegistry - the AppHost's application registry (008 section 17).
 * Backed by the shared plugin store; validates registrations and keeps
 * the canonical RegisteredApp metadata used by the dock, sidebar and
 * workspace renderer.
 */
export class AppRegistry {
  /** Register an app; duplicate ids and invalid metadata are rejected. */
  register(app: RegisteredApp): void {
    if (!app.id || !app.name) {
      throw new Error('RegisteredApp requires a non-empty id and name');
    }
    if (!app.version) {
      throw new Error(`RegisteredApp ${app.id} requires a version`);
    }
    usePluginStore.getState().registerApp(app);
  }

  unregister(appId: string): void {
    usePluginStore.getState().unregisterApp(appId);
  }

  get(appId: string): RegisteredApp | undefined {
    return usePluginStore.getState().getApp(appId);
  }

  list(): readonly RegisteredApp[] {
    return usePluginStore.getState().apps;
  }

  has(appId: string): boolean {
    return usePluginStore.getState().isRegistered(appId);
  }
}

/** Legal lifecycle transitions (002 section 8 app lifecycle). */
const LIFECYCLE_TRANSITIONS: Readonly<Record<AppLifecyclePhase, readonly AppLifecyclePhase[]>> = {
  registered: ['loaded', 'unloaded'],
  loaded: ['running', 'unloaded'],
  running: ['suspended', 'unloaded', 'crashed'],
  suspended: ['running', 'unloaded', 'crashed'],
  unloaded: [],
  crashed: ['unloaded'],
};

/**
 * AppLifecycleManager - drives per-app lifecycle phases and publishes the
 * APP_* events on every legal transition (002 section 8 / 003 section 8).
 */
export class AppLifecycleManager {
  constructor(private readonly registry: AppRegistry) {}

  private readonly emitters: Array<(type: string, payload: Record<string, unknown>) => void> = [];

  /** Attach an event emitter (the shell wires the shared event bus). */
  onTransition(emitter: (type: string, payload: Record<string, unknown>) => void): void {
    this.emitters.push(emitter);
  }

  transition(appId: string, next: AppLifecyclePhase): { ok: boolean; error?: string } {
    if (!this.registry.has(appId)) {
      return { ok: false, error: `Unknown app: ${appId}` };
    }
    const current = this.phase(appId);
    if (!current) {
      return { ok: false, error: `Unknown app: ${appId}` };
    }
    const legal = LIFECYCLE_TRANSITIONS[current];
    if (!legal.includes(next)) {
      return { ok: false, error: `Illegal transition ${current} -> ${next} for ${appId}` };
    }
    usePluginStore.getState().setPhase(appId, next);
    this.emit(appId, current, next);
    return { ok: true };
  }

  phase(appId: string): AppLifecyclePhase | null {
    const phase = usePluginStore.getState().phases[appId];
    return phase ?? null;
  }

  private emit(appId: string, from: AppLifecyclePhase, to: AppLifecyclePhase): void {
    const type =
      to === 'running' ? 'APP_RESUMED' : to === 'suspended' ? 'APP_SUSPENDED' : to === 'crashed' ? 'APP_CRASHED' : null;
    if (type) {
      for (const emitter of this.emitters) emitter(type, { appId, from, to });
    }
  }
}
