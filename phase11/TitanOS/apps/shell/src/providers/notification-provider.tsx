import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { notificationService } from '../services/notification-service';
import { useNotificationStore } from '../stores/notification-store';

interface NotificationContextValue {
  create: (input: { title: string; description: string; type: import('@titan/types').NotificationType; source: string }) => import('@titan/types').TitanNotification;
  markRead: (id: string) => void;
  markAllRead: () => void;
  clear: () => void;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

/**
 * NotificationProvider - mirrors the notification center service into
 * reactive shell state (008 section 5 NotificationProvider). Any mutation
 * through the service or TitanAPI.notifications flows into the store.
 */
export function NotificationProvider({ children }: { children: ReactNode }) {
  const sync = useNotificationStore((state) => state.sync);

  useEffect(() => {
    sync(notificationService.list());
    return notificationService.subscribe((notifications) => {
      sync(notifications);
    });
  }, [sync]);

  return (
    <NotificationContext.Provider
      value={{
        create: (input) => {
          const notification = notificationService.create(input);
          return notification;
        },
        markRead: (id) => notificationService.markRead(id),
        markAllRead: () => notificationService.markAllRead(),
        clear: () => notificationService.clear(),
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotificationCenter(): NotificationContextValue {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotificationCenter must be used inside NotificationProvider');
  }
  return context;
}
