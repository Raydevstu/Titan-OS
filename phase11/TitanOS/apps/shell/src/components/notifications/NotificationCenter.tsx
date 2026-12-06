import { AlertTriangle, Bell, CheckCheck, CircleCheck, CircleX, Info, Trash2, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { NotificationType, TitanNotification } from '@titan/types';
import { useLayoutStore } from '../../stores/layout-store';
import { useNotificationStore } from '../../stores/notification-store';

const TYPE_META: Readonly<Record<NotificationType, { icon: LucideIcon; className: string; label: string }>> = {
  info: { icon: Info, className: 'text-sky-500', label: 'Info' },
  success: { icon: CircleCheck, className: 'text-emerald-500', label: 'Success' },
  warning: { icon: AlertTriangle, className: 'text-amber-500', label: 'Warning' },
  error: { icon: CircleX, className: 'text-destructive', label: 'Error' },
  system: { icon: Bell, className: 'text-primary', label: 'System' },
};

const TYPE_FILTERS: ReadonlyArray<{ id: NotificationType | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'system', label: 'System' },
  { id: 'info', label: 'Info' },
  { id: 'success', label: 'Success' },
  { id: 'warning', label: 'Warnings' },
  { id: 'error', label: 'Errors' },
];

/**
 * NotificationCenter - right slide-over panel with active notifications,
 * history and filters (002 section 15 / 008 section 21).
 */
export function NotificationCenter() {
  const open = useLayoutStore((state) => state.notificationsOpen);
  const setOpen = useLayoutStore((state) => state.setNotificationsOpen);
  const notifications = useNotificationStore((state) => state.notifications);
  const filter = useNotificationStore((state) => state.filter);
  const typeFilter = useNotificationStore((state) => state.typeFilter);
  const setFilter = useNotificationStore((state) => state.setFilter);
  const setTypeFilter = useNotificationStore((state) => state.setTypeFilter);
  const markRead = useNotificationStore((state) => state.markRead);
  const markAllRead = useNotificationStore((state) => state.markAllRead);
  const clear = useNotificationStore((state) => state.clear);

  const visible = notifications.filter((entry) => {
    if (filter === 'unread' && entry.read) return false;
    if (typeFilter !== 'all' && entry.type !== typeFilter) return false;
    return true;
  });

  if (!open) return null;

  return (
    <>
      <div
        aria-hidden
        onClick={() => setOpen(false)}
        className="fixed inset-0 z-30 bg-black/30 backdrop-blur-[1px]"
      />
      <aside
        role="region"
        aria-label="Notification center"
        className="fixed bottom-7 right-0 top-10 z-40 flex w-80 flex-col border-l border-border bg-popover shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
          <div>
            <h2 className="text-sm font-semibold">Notifications</h2>
            <p className="text-[10px] text-muted-foreground">
              {notifications.filter((entry) => !entry.read).length} unread · {notifications.length} total
            </p>
          </div>
          <div className="flex items-center gap-0.5">
            <PanelButton label="Mark all read" onClick={markAllRead}>
              <CheckCheck size={14} />
            </PanelButton>
            <PanelButton label="Clear all" onClick={clear} danger>
              <Trash2 size={14} />
            </PanelButton>
            <PanelButton label="Close" onClick={() => setOpen(false)}>
              <X size={14} />
            </PanelButton>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-3 py-2">
          <button
            type="button"
            onClick={() => setFilter(filter === 'unread' ? 'all' : 'unread')}
            aria-pressed={filter === 'unread'}
            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-medium transition-colors ${
              filter === 'unread' ? 'border-primary/60 bg-primary/10' : 'border-border text-muted-foreground hover:bg-accent'
            }`}
          >
            Unread only
          </button>
          {TYPE_FILTERS.map((type) => (
            <button
              key={type.id}
              type="button"
              onClick={() => setTypeFilter(type.id)}
              aria-pressed={typeFilter === type.id}
              className={`rounded-full border px-2.5 py-0.5 text-[10px] font-medium transition-colors ${
                typeFilter === type.id
                  ? 'border-primary/60 bg-primary/10'
                  : 'border-border text-muted-foreground hover:bg-accent'
              }`}
            >
              {type.label}
            </button>
          ))}
        </div>

        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-2">
          {visible.length === 0 ? (
            <p className="px-2 py-8 text-center text-xs text-muted-foreground">No notifications</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {visible.map((notification) => (
                <NotificationRow
                  key={notification.id}
                  notification={notification}
                  onMarkRead={() => markRead(notification.id)}
                />
              ))}
            </ul>
          )}
        </div>
      </aside>
    </>
  );
}

function NotificationRow({ notification, onMarkRead }: { notification: TitanNotification; onMarkRead: () => void }) {
  const meta = TYPE_META[notification.type];
  const Icon = meta.icon;
  return (
    <li
      className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 transition-colors hover:bg-accent/60 ${
        notification.read ? 'border-border/60 opacity-70' : 'border-border bg-card'
      }`}
      onClick={onMarkRead}
    >
      <Icon size={14} className={`mt-0.5 shrink-0 ${meta.className}`} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium text-foreground">
          {notification.title}
          {!notification.read ? (
            <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-primary align-middle" />
          ) : null}
        </p>
        <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{notification.description}</p>
        <p className="mt-1 text-[10px] text-muted-foreground/70">
          {meta.label} · {notification.source} · {formatTime(notification.timestamp)}
        </p>
      </div>
    </li>
  );
}

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function PanelButton({
  label,
  onClick,
  danger = false,
  children,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground ${
        danger ? 'hover:bg-destructive/15 hover:text-destructive' : ''
      }`}
    >
      {children}
    </button>
  );
}
