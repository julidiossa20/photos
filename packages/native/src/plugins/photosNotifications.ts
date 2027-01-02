import { registerPlugin, WebPlugin } from '@capacitor/core';
import { type NativeErrorCode, unavailable } from './core';

export type NotificationCategory =
  | 'uploads'
  | 'backup'
  | 'bills'
  | 'documents'
  | 'calendar'
  | 'updates';
export type NotificationCategories = Record<NotificationCategory, boolean>;
export interface Reminder {
  key: string;
  category: NotificationCategory;
  title: string;
  body: string;
  /** ISO date-time or epoch milliseconds. */
  at: string | number;
}
/** Background reminder sync with the Home feed (WorkManager, about every 6 h). */
export interface ReminderSyncStatus {
  /** ISO time of the last successful sync; null when it never succeeded. */
  lastSyncAt: string | null;
  lastError: NativeErrorCode | null;
  /** Reminders currently scheduled on the device. */
  count: number;
}

export interface PhotosNotificationsPlugin {
  checkPermission(): Promise<{ granted: boolean }>;
  requestPermission(): Promise<{ granted: boolean }>;
  setCategories(options: NotificationCategories): Promise<void>;
  syncReminders(options: { reminders: Reminder[] }): Promise<void>;
  /** Reads the Home reminder feed now; rejects with not_found on servers without it. */
  syncNow(): Promise<ReminderSyncStatus>;
  getSyncStatus(): Promise<ReminderSyncStatus>;
}

class PhotosNotificationsWeb
  extends WebPlugin
  implements PhotosNotificationsPlugin
{
  async checkPermission() {
    return { granted: false };
  }
  requestPermission = unavailable;
  setCategories = unavailable;
  syncReminders = unavailable;
  syncNow = unavailable;
  getSyncStatus = unavailable;
}

export const PhotosNotifications = registerPlugin<PhotosNotificationsPlugin>(
  'PhotosNotifications',
  { web: () => new PhotosNotificationsWeb() },
);
