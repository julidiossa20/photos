import type { Config } from '../../config/env.js';
import type { StorageSettings } from './volume.js';

export function storageSettings(config: Config): StorageSettings | undefined {
  if (config.MEDIA_ROOT && config.MEDIA_VOLUME_ID) {
    return {
      root: config.MEDIA_ROOT,
      volumeId: config.MEDIA_VOLUME_ID,
      maxBytes: config.MEDIA_MAX_BYTES,
      requireMount: config.MEDIA_REQUIRE_MOUNT,
    };
  }
}
