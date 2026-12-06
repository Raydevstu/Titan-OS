import type {
  EventBusStats,
  EventPriority,
  EventHandler,
  PublishOptions,
  TitanEvent,
} from '@titan/types';
import { DEFAULT_EVENT_PRIORITIES } from '@titan/types';

/**
 * Titan Event Bus - the nervous system of TitanOS (005-Event-Bus-and-IPC-Spec).
 *
 * Rules implemented here:
 * - publish() / subscribe() / unsubscribe() / replay() public API
 * - every event is wrapped in the canonical TitanEvent envelope
 * - subscribers are invoked in priority order (critical first)
 * - a throwing subscriber never breaks the publisher: the failed
 *   delivery is captured on the dead-letter queue (005 section 24)
 * - recent history is kept in a ring buffer for replay() (005 section 10)
 */
export class EventBus {
  private readonly subscribers = new Map<string, Set<EventHandler>>();
  /** Delivery order: critical > high > normal > low. */
  private static readonly PRIORITY_ORDER: Readonly<Record<EventPriority, number>> = {
    critical: 0,
    high: 1,
    normal: 2,
    low: 3,
  };

  private readonly history: TitanEvent[] = [];
  private readonly deadLetters: TitanEvent[] = [];
  private eventCounter = 0;
  private stats: EventBusStats = {
    published: 0,
    delivered: 0,
    deadLettered: 0,
    subscriberCount: 0,
  };

  constructor(
    private readonly options: {
      readonly historyLimit?: number;
      readonly deadLetterLimit?: number;
      readonly idGenerator?: () => string;
    } = {},
  ) {
    if (options.historyLimit !== undefined && options.historyLimit < 0) {
      throw new Error('EventBus historyLimit must be a non-negative number');
    }
  }

  /** Publish an event and deliver it synchronously to every subscriber. */
  publish<TPayload>(
    type: string,
    payload: TPayload,
    options: PublishOptions = {},
  ): TitanEvent<TPayload> {
    if (typeof type !== 'string' || type.length === 0) {
      throw new Error('EventBus.publish requires a non-empty event type');
    }
    const event: TitanEvent<TPayload> = {
      id: this.nextId(),
      type,
      source: options.source ?? 'unknown',
      timestamp: Date.now(),
      version: options.version ?? 1,
      priority: options.priority ?? this.defaultPriority(type),
      payload,
    };
    this.stats = { ...this.stats, published: this.stats.published + 1 };
    this.recordHistory(event);
    this.deliver(event);
    return event;
  }

  /** Subscribe to a topic. Returns an unsubscribe function. */
  subscribe<TPayload>(type: string, handler: EventHandler<TPayload>): () => void {
    if (typeof handler !== 'function') {
      throw new Error('EventBus.subscribe requires a handler function');
    }
    let set = this.subscribers.get(type);
    if (!set) {
      set = new Set();
      this.subscribers.set(type, set);
    }
    const added = !set.has(handler as EventHandler);
    if (added) {
      set.add(handler as EventHandler);
      this.stats = { ...this.stats, subscriberCount: this.stats.subscriberCount + 1 };
    }
    return () => this.unsubscribe(type, handler);
  }

  /** Remove a previously registered handler. */
  unsubscribe<TPayload>(type: string, handler: EventHandler<TPayload>): void {
    const set = this.subscribers.get(type);
    if (!set) return;
    if (set.delete(handler as EventHandler)) {
      this.stats = { ...this.stats, subscriberCount: Math.max(0, this.stats.subscriberCount - 1) };
    }
    if (set.size === 0) {
      this.subscribers.delete(type);
    }
  }

  /** Replay the most recent `count` events (005 section 10). */
  replay(count: number): readonly TitanEvent[] {
    if (count <= 0) return [];
    return this.history.slice(-count);
  }

  /** Dead-lettered events: deliveries whose subscriber threw (005 section 24). */
  deadLetterQueue(): readonly TitanEvent[] {
    return [...this.deadLetters];
  }

  getStats(): EventBusStats {
    return { ...this.stats };
  }

  /** Number of topics that currently have at least one subscriber. */
  topicCount(): number {
    return this.subscribers.size;
  }

  private deliver(event: TitanEvent): void {
    const handlers = [
      ...this.collectHandlers(event.type),
      ...this.collectHandlers('*'),
    ].sort(
      (a, b) => EventBus.PRIORITY_ORDER[a.priority] - EventBus.PRIORITY_ORDER[b.priority],
    );
    for (const entry of handlers) {
      try {
        entry.handler(event);
        this.stats = { ...this.stats, delivered: this.stats.delivered + 1 };
      } catch (error) {
        this.stats = { ...this.stats, deadLettered: this.stats.deadLettered + 1 };
        this.deadLetters.push(event);
        if (this.deadLetters.length > (this.options.deadLetterLimit ?? 100)) {
          this.deadLetters.shift();
        }
        // A failing subscriber must never break the publisher or other
        // subscribers; the error is surfaced on the next bus read.
        this.busError = error instanceof Error ? error : new Error(String(error));
      }
    }
  }

  private busError: Error | null = null;

  /** Last subscriber failure captured by the bus, if any (test/observability aid). */
  lastError(): Error | null {
    return this.busError;
  }

  private collectHandlers(type: string): Array<{ priority: EventPriority; handler: EventHandler }> {
    const set = this.subscribers.get(type);
    if (!set) return [];
    // Subscriber priority is derived from the topic default; per-subscriber
    // priority ordering arrives with the routing engine in a later phase.
    const priority = this.defaultPriority(type);
    return [...set].map((handler) => ({ priority, handler }));
  }

  private recordHistory(event: TitanEvent): void {
    this.history.push(event);
    const limit = this.options.historyLimit ?? 500;
    if (this.history.length > limit) {
      this.history.splice(0, this.history.length - limit);
    }
  }

  private defaultPriority(type: string): EventPriority {
    const known = DEFAULT_EVENT_PRIORITIES[type as keyof typeof DEFAULT_EVENT_PRIORITIES];
    return known ?? 'normal';
  }

  private nextId(): string {
    this.eventCounter += 1;
    const generator = this.options.idGenerator;
    if (generator) return generator();
    return `evt_${Date.now().toString(36)}_${this.eventCounter.toString(36)}`;
  }
}
