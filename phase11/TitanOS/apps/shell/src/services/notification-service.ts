import { NotificationCenterService } from '@titan/core-notification-center';

/**
 * notification-service - process singleton for the notification center
 * (008 section 24). The shell store mirrors it; the SDK notifications
 * module and TitanAPI.notifications.create() delegate to it.
 */
export const notificationService = new NotificationCenterService(50);
