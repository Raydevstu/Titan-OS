import { EventBus } from '@titan/events';
import { bindStateEventBus } from '@titan/state';
import { getLogger } from '@titan/logging';
import type { EventBusStats, TitanEvent } from '@titan/types';

/**
 * Process-wide Titan event bus runtime (005-Event-Bus-and-IPC-Spec).
 * The singleton wires the @titan/state stores to the bus so every store
 * mutation becomes a TitanEvent automatically.
 */
let bus: EventBus | null = null;

export function initEventBus(options?: { historyLimit?: number; deadLetterLimit?: number }): EventBus {
  if (bus) return bus;
  bus = new EventBus({
    historyLimit: options?.historyLimit ?? 500,
    deadLetterLimit: options?.deadLetterLimit ?? 100,
  });
  bindStateEventBus(bus);
  const log = getLogger('event-bus');
  bus.subscribe('*', (event: TitanEvent) => {
    if (event.priority === 'critical') {
      log.error('critical event', { type: event.type, source: event.source });
    }
  });
  return bus;
}

/** The shared bus; initializes on first use. */
export function getEventBus(): EventBus {
  return bus ?? initEventBus();
}

/** Bus statistics for the status bar and observability surfaces. */
export function getEventBusStats(): EventBusStats {
  return getEventBus().getStats();
}

/** Test hook: drop the singleton so the next init creates a fresh bus. */
export function resetEventBusForTests(): void {
  bus = null;
}
