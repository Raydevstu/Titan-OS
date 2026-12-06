import type { ComponentType } from 'react';

/**
 * ViewRegistry - dynamic view components for plugin applications
 * (003 section 10 render contract). System apps resolve through the
 * static APP_COMPONENTS map; plugin apps register their component here
 * at load time under the `plugin://<id>` entry and drop it on unload.
 *
 * The registry is intentionally outside core: components are a shell
 * (React) concern, while the core plugin loader treats the component
 * as an opaque value.
 */
const views = new Map<string, ComponentType>();

/** Register a view component under an entry key (idempotent). */
export function registerViewComponent(entry: string, component: ComponentType): void {
  views.set(entry, component);
}

/** Drop a view component (plugin unload / uninstall). */
export function unregisterViewComponent(entry: string): void {
  views.delete(entry);
}

/** Resolve a view component by entry key, or undefined. */
export function resolveViewComponent(entry: string): ComponentType | undefined {
  return views.get(entry);
}

/** True when a dynamic view is registered under the entry. */
export function hasViewComponent(entry: string): boolean {
  return views.has(entry);
}

/** Test seam: drop every dynamic view. */
export function clearViewComponents(): void {
  views.clear();
}
