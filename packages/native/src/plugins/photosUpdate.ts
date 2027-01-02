import {
  type PluginListenerHandle,
  registerPlugin,
  WebPlugin,
} from '@capacitor/core';
import { unavailable } from './core';

export interface InstalledVersion {
  versionName: string;
  versionCode: number;
  signerSha256: string;
}
export interface UpdateProgress {
  bytes: number;
  total: number;
}

export interface PhotosUpdatePlugin {
  getInstalled(): Promise<InstalledVersion>;
  downloadAndInstall(options: {
    url: string;
    sha256: string;
    sizeBytes: number;
    versionCode: number;
    /** Must match the installed app: native code refuses another instance's APK. */
    applicationId: string;
  }): Promise<{ status: 'installer_opened' | 'permission_required' }>;
  addListener(
    event: 'updateProgress',
    handler: (data: UpdateProgress) => void,
  ): Promise<PluginListenerHandle>;
}

class PhotosUpdateWeb extends WebPlugin {
  getInstalled = unavailable;
  downloadAndInstall = unavailable;
}

export const PhotosUpdate = registerPlugin<PhotosUpdatePlugin>('PhotosUpdate', {
  web: () => new PhotosUpdateWeb() as unknown as PhotosUpdatePlugin,
});
