import { useWindowStore, useWorkspaceStore } from '@titan/state';
import { getLogger } from '@titan/logging';
import { getEventBus } from '@titan/core-event-bus';
import { workspaceService } from './workspace-service';

const log = getLogger('layout-service');

const AUTOSAVE_DEBOUNCE_MS = 400;

/**
 * LayoutService - session autosave and crash-recovery persistence
 * (008 sections 18 and 26). Every windowStore mutation is debounced-saved
 * for the active workspace; a beforeunload flush protects hard closes.
 */
export class LayoutService {
  private autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  private unsubscribeWindowStore: (() => void) | null = null;
  private unloadFlush: (() => void) | null = null;

  /** Arm autosave wiring. Idempotent; called once at boot. */
  init(): void {
    if (this.unsubscribeWindowStore) return;
    this.unsubscribeWindowStore = useWindowStore.subscribe(() => {
      this.scheduleAutosave();
    });
    this.unloadFlush = () => this.flush();
    window.addEventListener('beforeunload', this.unloadFlush);
    log.debug('layout autosave armed');
  }

  /** Debounced save of the current workspace session. */
  scheduleAutosave(): void {
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
    this.autosaveTimer = setTimeout(() => {
      this.autosaveTimer = null;
      this.flush();
    }, AUTOSAVE_DEBOUNCE_MS);
  }

  /** Save the active workspace session immediately. */
  flush(): void {
    const workspace = useWorkspaceStore.getState().currentWorkspace();
    if (!workspace) return;
    workspaceService.engine.saveSession(workspace.id);
  }

  /** Tear down wiring (tests). */
  dispose(): void {
    if (this.autosaveTimer) {
      clearTimeout(this.autosaveTimer);
      this.autosaveTimer = null;
    }
    this.unsubscribeWindowStore?.();
    this.unsubscribeWindowStore = null;
    if (this.unloadFlush) {
      window.removeEventListener('beforeunload', this.unloadFlush);
      this.unloadFlush = null;
    }
  }
}

/** Process-wide layout service instance. */
export const layoutService = new LayoutService();

/** Publish layout persistence events for observability. */
export function publishLayoutSaved(workspaceId: string): void {
  getEventBus().publish(
    'LAYOUT_UPDATED',
    { reason: 'session-saved', workspaceId },
    { source: 'layout-service' },
  );
}
