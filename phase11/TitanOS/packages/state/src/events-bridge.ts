import type { EventPriority } from '@titan/types';
import { EventBus } from '@titan/events';

/**
 * Bridge between @titan/state stores and the shared Titan event bus.
 *
 * Stores never import the bus singleton directly: the shell runtime binds
 * the process-wide bus during boot, which keeps stores deterministic and
 * testable in isolation (state package tests run without the runtime).
 */
let activeBus: EventBus | null = null;

export function bindStateEventBus(bus: EventBus): void {
  activeBus = bus;
}

/** Publish a state-originated event if a bus has been bound. */
export function publishStateEvent(
  type: string,
  payload: unknown,
  options?: { source?: string; priority?: EventPriority },
): void {
  if (!activeBus) return;
  activeBus.publish(type, payload, options);
}
