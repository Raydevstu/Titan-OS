import { AppRegistry, AppLifecycleManager } from '@titan/core-app-host';

/**
 * Process-wide app registry + lifecycle manager (008 section 17).
 * System apps register here at boot; Phase 4 plugins extend the same
 * registry through the plugin manager.
 */
export const appRegistry = new AppRegistry();

export const appLifecycle = new AppLifecycleManager(appRegistry);
