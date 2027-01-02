import { registerPlugin, WebPlugin } from '@capacitor/core';
import { unavailable } from './core';

export type NetworkType = 'wifi' | 'cellular' | 'ethernet' | 'none';
export interface NetworkStatus {
  connected: boolean;
  type: NetworkType;
  vpn: boolean;
  metered: boolean;
}
export interface DeviceInfo {
  versionName: string;
  versionCode: number;
  sdkInt: number;
  appId: string;
  gitRevision?: string;
}
export type ProbeError = 'dns' | 'tls' | 'unreachable' | 'timeout' | 'http';
export interface ProbeResult {
  ok: boolean;
  status?: number;
  error?: ProbeError;
}
export interface StorageUsage {
  cacheBytes: number;
  tempBytes: number;
  pendingBytes: number;
}

export interface PhotosDevicePlugin {
  getInfo(): Promise<DeviceInfo>;
  getNetwork(): Promise<NetworkStatus>;
  probeServer(options: { url: string }): Promise<ProbeResult>;
  getStorageUsage(): Promise<StorageUsage>;
  clearCache(): Promise<void>;
  addListener(
    event: 'networkChange',
    handler: (status: NetworkStatus) => void,
  ): Promise<import('@capacitor/core').PluginListenerHandle>;
}

function browserNetwork(): NetworkStatus {
  const online = globalThis.navigator?.onLine ?? true;
  return {
    connected: online,
    type: online ? 'wifi' : 'none',
    vpn: false,
    metered: false,
  };
}

class PhotosDeviceWeb extends WebPlugin {
  constructor() {
    super();
    if (typeof window === 'undefined') return;
    const notify = () =>
      this.notifyListeners('networkChange', browserNetwork());
    window.addEventListener('online', notify);
    window.addEventListener('offline', notify);
  }
  getInfo = unavailable;
  async getNetwork() {
    return browserNetwork();
  }
  async probeServer({ url }: { url: string }): Promise<ProbeResult> {
    try {
      const response = await fetch(url, {
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      });
      return response.ok
        ? { ok: true, status: response.status }
        : { ok: false, status: response.status, error: 'http' };
    } catch (error) {
      return {
        ok: false,
        error:
          error instanceof DOMException && error.name === 'TimeoutError'
            ? 'timeout'
            : 'unreachable',
      };
    }
  }
  getStorageUsage = unavailable;
  clearCache = unavailable;
}

export const PhotosDevice = registerPlugin<PhotosDevicePlugin>('PhotosDevice', {
  web: () => new PhotosDeviceWeb() as unknown as PhotosDevicePlugin,
});
