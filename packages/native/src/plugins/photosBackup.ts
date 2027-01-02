import { registerPlugin, WebPlugin } from '@capacitor/core';
import { unavailable } from './core';

export interface BackupFolder {
  id: string;
  name: string;
}
export interface BackupSettings {
  enabled: boolean;
  photos: boolean;
  videos: boolean;
  wifiOnly: boolean;
  chargingOnly: boolean;
  includeExisting: boolean;
  folders: BackupFolder[];
}
export interface BackupStatus extends BackupSettings {
  lastSyncAt: string | number | null;
  counts: { backedUp: number; pending: number; failed: number };
}

export interface PhotosBackupPlugin {
  getStatus(): Promise<BackupStatus>;
  listFolders(): Promise<{ folders: (BackupFolder & { count: number })[] }>;
  estimate(options: {
    photos: boolean;
    videos: boolean;
    folders: BackupFolder[];
    includeExisting: boolean;
  }): Promise<{ count: number; bytes: number }>;
  configure(options: BackupSettings): Promise<void>;
  syncNow(): Promise<void>;
  /** `location`: photo location access, so uploads keep their GPS metadata. */
  requestPermissions(): Promise<{
    granted: boolean;
    partial: boolean;
    location?: boolean;
  }>;
}

class PhotosBackupWeb extends WebPlugin implements PhotosBackupPlugin {
  getStatus = unavailable;
  listFolders = unavailable;
  estimate = unavailable;
  configure = unavailable;
  syncNow = unavailable;
  requestPermissions = unavailable;
}

export const PhotosBackup = registerPlugin<PhotosBackupPlugin>('PhotosBackup', {
  web: () => new PhotosBackupWeb(),
});
