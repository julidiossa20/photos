import type { AndroidReleaseManifest } from '@photos/shared';

export type UpdateDecision = 'none' | 'optional' | 'required';

/** Optional when a newer build exists; required when installed < minimum. */
export function updateDecision(
  installedVersionCode: number,
  manifest: Pick<
    AndroidReleaseManifest,
    'versionCode' | 'minSupportedVersionCode'
  >,
): UpdateDecision {
  if (installedVersionCode < manifest.minSupportedVersionCode)
    return 'required';
  return manifest.versionCode > installedVersionCode ? 'optional' : 'none';
}

const checkKey = 'photos-native-update-check';
export const updateInterval = 24 * 60 * 60 * 1000;

interface CheckRecord {
  at: number;
  required: boolean;
}

function readCheck(): CheckRecord | undefined {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(checkKey) ?? 'null');
    if (
      typeof value === 'object' &&
      value !== null &&
      typeof (value as CheckRecord).at === 'number'
    )
      return value as CheckRecord;
  } catch {
    // A damaged record only triggers one more check.
  }
  return;
}

/** At most once a day, but every start while an update is mandatory. */
export function updateCheckDue(now = Date.now(), record = readCheck()) {
  if (!record || record.required) return true;
  return now - record.at >= updateInterval || now < record.at;
}

export function recordUpdateCheck(required: boolean, now = Date.now()) {
  try {
    localStorage.setItem(checkKey, JSON.stringify({ at: now, required }));
  } catch {
    // The next start checks again.
  }
}

export function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${new Intl.NumberFormat('es', { maximumFractionDigits: unit ? 1 : 0 }).format(value)} ${units[unit]}`;
}

const androidVersions: Record<number, string> = {
  24: '7.0',
  25: '7.1',
  26: '8.0',
  27: '8.1',
  28: '9',
  29: '10',
  30: '11',
  31: '12',
  32: '12L',
  33: '13',
  34: '14',
  35: '15',
  36: '16',
};

export function androidVersionLabel(sdk: number) {
  const name = androidVersions[sdk];
  return name ? `Android ${name} (API ${sdk})` : `API ${sdk}`;
}
