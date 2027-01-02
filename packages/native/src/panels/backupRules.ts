import { formatBytes } from '@photos/ui/OperationProgress';
import type {
  BackupSettings as BackupConfig,
  BackupFolder,
} from '../plugins/photosBackup';

export type BackupChoice = {
  photos: boolean;
  videos: boolean;
  wifiOnly: boolean;
  /** Only meaningful when wifiOnly is off: the person accepts spending mobile data. */
  allowCellular: boolean;
  chargingOnly: boolean;
  includeExisting: boolean;
  folders: BackupFolder[];
};

/** Defaults shown before the person gives consent: nothing runs until they enable it. */
export const defaultBackupChoice: BackupChoice = {
  photos: true,
  videos: false,
  wifiOnly: true,
  allowCellular: false,
  chargingOnly: true,
  includeExisting: false,
  folders: [],
};

/** Reason the choice cannot be saved, or undefined when it is valid. */
export function backupProblem(choice: BackupChoice) {
  if (!choice.photos && !choice.videos)
    return 'Elige fotografías, vídeos o ambos.';
  if (!choice.wifiOnly && !choice.allowCellular)
    return 'Activa «Solo Wi-Fi» o permite usar datos móviles.';
  return undefined;
}

/**
 * Backing up the existing library can be large, so it always needs an
 * estimate and an explicit confirmation; only-new backups do not.
 */
export function needsEstimate(choice: BackupChoice) {
  return choice.includeExisting;
}

export function confirmationText(estimate: { count: number; bytes: number }) {
  if (estimate.count === 0)
    return 'No hay archivos anteriores que respaldar con esta selección.';
  return `Se respaldarán ${estimate.count.toLocaleString('es')} ${
    estimate.count === 1 ? 'archivo' : 'archivos'
  } (${formatBytes(estimate.bytes)}).`;
}

/** The native layer only knows "Wi-Fi only"; mobile data is allowed when that is off. */
export function nativeConfiguration(
  choice: BackupChoice,
  enabled: boolean,
): BackupConfig {
  return {
    enabled,
    photos: choice.photos,
    videos: choice.videos,
    wifiOnly: choice.wifiOnly || !choice.allowCellular,
    chargingOnly: choice.chargingOnly,
    includeExisting: choice.includeExisting,
    folders: choice.folders,
  };
}

/** Reads the stored native settings back into the form. */
export function choiceFromStatus(status: BackupConfig): BackupChoice {
  return {
    photos: status.photos,
    videos: status.videos,
    wifiOnly: status.wifiOnly,
    allowCellular: !status.wifiOnly,
    chargingOnly: status.chargingOnly,
    includeExisting: status.includeExisting,
    folders: status.folders,
  };
}
