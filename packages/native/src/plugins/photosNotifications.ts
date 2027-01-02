import { registerPlugin, WebPlugin } from '@capacitor/core';
import { unavailable } from './core';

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

export interface PhotosNotificationsPlugin {
  checkPermission(): Promise<{ granted: boolean }>;
  requestPermission(): Promise<{ granted: boolean }>;
  setCategories(options: NotificationCategories): Promise<void>;
  syncReminders(options: { reminders: Reminder[] }): Promise<void>;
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
}

export const PhotosNotifications = registerPlugin<PhotosNotificationsPlugin>(
  'PhotosNotifications',
  { web: () => new PhotosNotificationsWeb() },
);
