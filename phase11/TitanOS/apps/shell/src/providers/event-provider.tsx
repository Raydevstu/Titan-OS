import { createContext, useContext, useEffect, type ReactNode } from 'react';
import type { EventHandler, TitanEvent } from '@titan/types';
import { getEventBus } from '@titan/core-event-bus';

interface EventContextValue {
  /** The process-wide Titan event bus (005-Event-Bus-and-IPC-Spec). */
  bus: ReturnType<typeof getEventBus>;
}

const EventContext = createContext<EventContextValue | null>(null);

/**
 * EventProvider - shares the event bus through context and powers the
 * useEventSubscription hook (008 section 5 EventProvider).
 */
export function EventProvider({ children }: { children: ReactNode }) {
  return <EventContext.Provider value={{ bus: getEventBus() }}>{children}</EventContext.Provider>;
}

export function useEventBus(): EventContextValue {
  const context = useContext(EventContext);
  if (!context) {
    throw new Error('useEventBus must be used inside EventProvider');
  }
  return context;
}

/** Subscribe to an event topic for the lifetime of the component. */
export function useEventSubscription<TPayload>(
  type: string,
  handler: EventHandler<TPayload>,
): void {
  const { bus } = useEventBus();
  useEffect(() => {
    const unsubscribe = bus.subscribe<TPayload>(type, handler);
    return unsubscribe;
  }, [bus, type, handler]);
}

/** Subscribe to every event flowing through the bus. */
export function useAllEvents(handler: (event: TitanEvent) => void): void {
  const { bus } = useEventBus();
  useEffect(() => {
    const unsubscribe = bus.subscribe('*', handler);
    return unsubscribe;
  }, [bus, handler]);
}
