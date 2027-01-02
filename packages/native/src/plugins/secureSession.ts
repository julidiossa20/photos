import { registerPlugin, WebPlugin } from '@capacitor/core';
import { unavailable } from './core';

export interface LockState {
  available: boolean;
  enabled: boolean;
  locked: boolean;
}

export interface SecureSessionPlugin {
  read(): Promise<{ token: string | null }>;
  write(options: { token: string }): Promise<void>;
  remove(): Promise<void>;
  setServer(options: { origin: string }): Promise<void>;
  /** fixed: the build connects only to this server (one APK per deployment). */
  getServer(): Promise<{ origin: string | null; fixed?: boolean }>;
  refresh(): Promise<{ accessToken: string; expiresAt: string | number }>;
  setBiometricLock(options: { enabled: boolean }): Promise<void>;
  getLockState(): Promise<LockState>;
  unlock(options: { reason: string }): Promise<{ unlocked: boolean }>;
}

class SecureSessionWeb extends WebPlugin implements SecureSessionPlugin {
  read = unavailable;
  write = unavailable;
  remove = unavailable;
  setServer = unavailable;
  async getServer() {
    return { origin: null };
  }
  refresh = unavailable;
  setBiometricLock = unavailable;
  async getLockState() {
    return { available: false, enabled: false, locked: false };
  }
  unlock = unavailable;
}

export const SecureSession = registerPlugin<SecureSessionPlugin>(
  'SecureSession',
  { web: () => new SecureSessionWeb() },
);
