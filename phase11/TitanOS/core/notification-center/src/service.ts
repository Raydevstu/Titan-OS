import type { NotificationType, TitanNotification } from '@titan/types';
import { notificationInputSchema } from '@titan/validation';

/**
 * NotificationCenterService - domain logic behind the notification center
 * (002 section 15 / 008 section 21). Owns notification state, history and
 * filters; the shell mirrors it reactively through notificationStore.
 */
export class NotificationCenterService {
  private notifications: TitanNotification[] = [];
  private sequence = 0;
  private readonly listeners = new Set<(notifications: readonly TitanNotification[]) => void>();

  constructor(private readonly maxHistory = 50) {
    if (maxHistory < 1) throw new Error('maxHistory must be positive');
  }

  /** Validate and create a notification, then notify subscribers. */
  create(
    input: { title: string; description: string; type: NotificationType; source: string },
    idGenerator: () => string = () => `note_${Date.now().toString(36)}_${(this.sequence += 1)}`,
  ): TitanNotification {
    const validated = notificationInputSchema.parse(input);
    const notification: TitanNotification = {
      ...validated,
      id: idGenerator(),
      timestamp: Date.now(),
      read: false,
    };
    this.notifications = [notification, ...this.notifications].slice(0, this.maxHistory);
    this.emit();
    return notification;
  }

  list(filter?: { type?: NotificationType; unreadOnly?: boolean }): readonly TitanNotification[] {
    return this.notifications.filter((entry) => {
      if (filter?.type && entry.type !== filter.type) return false;
      if (filter?.unreadOnly && entry.read) return false;
      return true;
    });
  }

  get(id: string): TitanNotification | undefined {
    return this.notifications.find((entry) => entry.id === id);
  }

  markRead(id: string): void {
    this.notifications = this.notifications.map((entry) =>
      entry.id === id ? { ...entry, read: true } : entry,
    );
    this.emit();
  }

  markAllRead(): void {
    this.notifications = this.notifications.map((entry) => ({ ...entry, read: true }));
    this.emit();
  }

  clear(): void {
    this.notifications = [];
    this.emit();
  }

  unreadCount(): number {
    return this.notifications.filter((entry) => !entry.read).length;
  }

  subscribe(listener: (notifications: readonly TitanNotification[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    const snapshot = this.list();
    for (const listener of this.listeners) listener(snapshot);
  }
}
