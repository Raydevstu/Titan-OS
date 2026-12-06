import { create } from 'zustand';
import type { NotificationType, TitanNotification } from '@titan/types';
import { notificationService } from '../services/notification-service';

export type NotificationFilter = 'all' | 'unread';

export interface NotificationState {
  notifications: readonly TitanNotification[];
  filter: NotificationFilter;
  typeFilter: NotificationType | 'all';
  /** Mirror the core notification service into reactive state. */
  sync: (notifications: readonly TitanNotification[]) => void;
  setFilter: (filter: NotificationFilter) => void;
  setTypeFilter: (type: NotificationType | 'all') => void;
  create: (input: { title: string; description: string; type: NotificationType; source: string }) => TitanNotification;
  markRead: (id: string) => void;
  markAllRead: () => void;
  clear: () => void;
  visible: () => readonly TitanNotification[];
  unreadCount: () => number;
}

/**
 * notificationStore - reactive shell mirror of the notification center
 * service (008 section 7). Mutations delegate to the core service, which
 * notifies this store through its subscription.
 */
export const useNotificationStore = create<NotificationState>()((set, get) => ({
  notifications: [],
  filter: 'all',
  typeFilter: 'all',
  sync: (notifications) => set({ notifications }),
  setFilter: (filter) => set({ filter }),
  setTypeFilter: (typeFilter) => set({ typeFilter }),
  create: (input) => notificationService.create(input),
  markRead: (id) => notificationService.markRead(id),
  markAllRead: () => notificationService.markAllRead(),
  clear: () => notificationService.clear(),
  visible: () => {
    const { notifications, filter, typeFilter } = get();
    return notifications.filter((entry) => {
      if (filter === 'unread' && entry.read) return false;
      if (typeFilter !== 'all' && entry.type !== typeFilter) return false;
      return true;
    });
  },
  unreadCount: () => get().notifications.filter((entry) => !entry.read).length,
}));
