import type { EpochMs, TitanId } from './common';

/** Notification severity classes (002-Core-Shell-Spec section 15). */
export type NotificationType = 'info' | 'warning' | 'error' | 'success' | 'system';

/** Input accepted when creating a notification. */
export interface NotificationInput {
  readonly title: string;
  readonly description: string;
  readonly type: NotificationType;
  readonly source: string;
}

/** A notification emitted by any TitanOS module (002 section 15). */
export interface TitanNotification extends NotificationInput {
  readonly id: TitanId;
  readonly timestamp: EpochMs;
  readonly read: boolean;
}
