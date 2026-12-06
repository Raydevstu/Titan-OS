import { useShellStore } from '@titan/state';
import { getLogger } from '@titan/logging';
import { notificationService } from '../services/notification-service';
import { StartupService } from './startup-service';

const log = getLogger('boot');

let bootPromise: Promise<void> | null = null;

/**
 * bootShell - single-shot shell bootstrap (008 section 3).
 * Repeated calls return the same promise; failures mark the shell failed
 * and surface through the boot splash + notification center.
 */
export function bootShell(): Promise<void> {
  if (bootPromise) return bootPromise;
  bootPromise = (async () => {
    const startup = new StartupService();
    try {
      const result = await startup.start();
      log.info('boot complete', { mode: result.runtimeMode, restored: result.restoredSession });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown boot failure';
      log.fatal('boot failed', { message });
      useShellStore.getState().markFailed(message);
      startup.runtime.markFailed(message);
      notificationService.create({
        title: 'Startup failed',
        description: message,
        type: 'error',
        source: 'boot',
      });
    }
  })();
  return bootPromise;
}

/** Test hook: allow a fresh boot in isolated test contexts. */
export function resetBootForTests(): void {
  bootPromise = null;
}
