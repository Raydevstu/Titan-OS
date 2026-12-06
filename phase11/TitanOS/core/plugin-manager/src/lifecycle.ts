import type { PluginState } from '@titan/types';

/**
 * Legal plugin lifecycle transitions (003 section 9).
 *
 *  installed --load--> loaded --activate--> active
 *     |  \                | ^                  |
 *     |  (disable)        v | (re-enable)      |
 *     |                 disabled <------------+
 *     |                   |
 *     v                   v
 *  unloaded  <-------- (unload from installed / loaded / disabled / failed)
 *  failed <---- (any runtime failure; recovery = unload, then install again)
 */
export const PLUGIN_LIFECYCLE_TRANSITIONS: Readonly<Record<PluginState, readonly PluginState[]>> = {
  installed: ['loaded', 'disabled', 'failed', 'unloaded'],
  loaded: ['active', 'disabled', 'failed', 'unloaded'],
  active: ['loaded', 'disabled', 'failed', 'unloaded'],
  disabled: ['loaded', 'failed', 'unloaded'],
  failed: ['unloaded'],
  unloaded: [],
};

/** True when `from -> to` is a legal plugin lifecycle transition. */
export function canTransitionPlugin(from: PluginState, to: PluginState): boolean {
  return PLUGIN_LIFECYCLE_TRANSITIONS[from].includes(to);
}

/** Every legal successor state of `state` (useful for UI affordances). */
export function nextPluginStates(state: PluginState): readonly PluginState[] {
  return PLUGIN_LIFECYCLE_TRANSITIONS[state];
}

/** True when a plugin in this state currently owns runtime resources. */
export function isRuntimeState(state: PluginState): boolean {
  return state === 'loaded' || state === 'active';
}
