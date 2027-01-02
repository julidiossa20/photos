import type { NativeFile } from '../plugins/photosFiles';
import type {
  TransferItem,
  TransferRequest,
  TransferSource,
  TransferStatus,
  TransferTarget,
} from '../plugins/photosTransfer';

type QueueStatus = TransferStatus;
export type QueueItem = Pick<
  TransferItem,
  'id' | 'name' | 'size' | 'bytesSent' | 'status' | 'error'
>;

/** What the person sees for the whole queue; "processing" means the bytes already arrived. */
export type QueuePhase =
  | 'empty'
  | 'uploading'
  | 'processing'
  | 'waiting_wifi'
  | 'waiting_network'
  | 'waiting_charging'
  | 'paused'
  | 'queued'
  | 'failed'
  | 'completed';

export type QueueSummary = {
  phase: QueuePhase;
  label: string;
  percent?: number;
  done: number;
  pending: number;
  failed: number;
  total: number;
  bytes: number;
  bytesSent: number;
};

const phaseLabels: Record<QueuePhase, string> = {
  empty: 'Sin cargas pendientes',
  uploading: 'Subiendo',
  processing: 'Procesando en el servidor',
  waiting_wifi: 'Esperando Wi-Fi',
  waiting_network: 'Esperando conexión',
  waiting_charging: 'Esperando a que el teléfono se cargue',
  paused: 'Pausado',
  queued: 'En cola',
  failed: 'Con errores',
  completed: 'Completado',
};

const finished = new Set<QueueStatus>(['completed', 'duplicate', 'cancelled']);

export function isFinished(item: QueueItem) {
  return finished.has(item.status);
}

/** The file reached the server and waits for its answer. */
export function isProcessing(item: QueueItem) {
  return (
    item.status === 'uploading' && item.size > 0 && item.bytesSent >= item.size
  );
}

export function itemLabel(item: QueueItem, wifiOnly = false) {
  if (isProcessing(item)) return phaseLabels.processing;
  switch (item.status) {
    case 'queued':
      return 'En cola';
    case 'uploading':
      return 'Subiendo';
    case 'paused':
      return 'Pausado';
    case 'waiting_network':
      return wifiOnly ? phaseLabels.waiting_wifi : phaseLabels.waiting_network;
    case 'waiting_charging':
      return phaseLabels.waiting_charging;
    case 'failed':
      return errorLabel(item.error);
    case 'completed':
      return 'Respaldado';
    case 'duplicate':
      return 'Ya estaba en el servidor';
    case 'cancelled':
      return 'Cancelado';
  }
}

const errorLabels: Record<string, string> = {
  not_found:
    'El archivo ya no está disponible en el teléfono. Vuelve a seleccionarlo.',
  permission_denied: 'Photos ya no tiene permiso para leer este archivo.',
  network: 'Se perdió la conexión.',
  dns: 'No se encontró el servidor.',
  tls: 'No se pudo verificar el certificado del servidor.',
  unreachable: 'El servidor no responde.',
  auth: 'La sesión caducó. Vuelve a iniciar sesión.',
  server: 'El servidor rechazó el archivo.',
  integrity: 'El archivo llegó dañado. Se volverá a enviar.',
  storage_full: 'No queda espacio disponible.',
  invalid: 'El archivo no es compatible.',
};

export function errorLabel(code?: string) {
  return (code && errorLabels[code]) || 'No se pudo subir el archivo.';
}

/** Message for a failed picker or action; empty when the person cancelled it. */
export function actionError(code: string | undefined, fallback: string) {
  if (code === 'cancelled') return '';
  if (code === 'permission_denied')
    return 'Photos no tiene permiso. Puedes darlo en los ajustes del teléfono.';
  if (code === 'storage_full') return errorLabels.storage_full ?? fallback;
  return fallback;
}

/** Single place that turns the native queue into numbers and a state for the interface. */
export function summarizeQueue(
  items: readonly QueueItem[],
  { wifiOnly = false }: { wifiOnly?: boolean } = {},
): QueueSummary {
  const relevant = items.filter((item) => item.status !== 'cancelled');
  const done = relevant.filter(isFinished).length;
  const failed = relevant.filter((item) => item.status === 'failed').length;
  const pending = relevant.length - done - failed;
  const bytes = relevant.reduce((sum, item) => sum + item.size, 0);
  const bytesSent = relevant.reduce(
    (sum, item) =>
      sum +
      (isFinished(item) ? item.size : Math.min(item.bytesSent, item.size)),
    0,
  );
  const has = (status: QueueStatus) =>
    relevant.some((item) => item.status === status);
  const uploading = relevant.filter((item) => item.status === 'uploading');
  const phase: QueuePhase = !relevant.length
    ? 'empty'
    : uploading.some((item) => !isProcessing(item))
      ? 'uploading'
      : uploading.length
        ? 'processing'
        : has('paused')
          ? 'paused'
          : has('waiting_network')
            ? wifiOnly
              ? 'waiting_wifi'
              : 'waiting_network'
            : has('waiting_charging')
              ? 'waiting_charging'
              : has('queued')
                ? 'queued'
                : failed
                  ? 'failed'
                  : 'completed';
  return {
    phase,
    label: phaseLabels[phase],
    percent:
      bytes > 0
        ? Math.min(100, Math.floor((bytesSent / bytes) * 100))
        : undefined,
    done,
    pending,
    failed,
    total: relevant.length,
    bytes,
    bytesSent,
  };
}

/**
 * Remaining time only when the measured speed is steady: at least three
 * samples whose spread stays under 35 % of their mean.
 */
export function stableEta(
  speeds: readonly number[],
  remainingBytes: number,
): number | undefined {
  const recent = speeds.slice(-5).filter((value) => value > 0);
  if (recent.length < 3 || remainingBytes <= 0) return undefined;
  const mean = recent.reduce((sum, value) => sum + value, 0) / recent.length;
  const deviation = Math.sqrt(
    recent.reduce((sum, value) => sum + (value - mean) ** 2, 0) / recent.length,
  );
  if (deviation / mean > 0.35) return undefined;
  return remainingBytes / mean;
}

export function isMediaFile(file: Pick<NativeFile, 'mimeType'>) {
  return /^(image|video)\//.test(file.mimeType);
}

/** Photos only accepts images and videos; anything else goes to Documents. */
export function suggestedTarget(
  files: readonly Pick<NativeFile, 'mimeType'>[],
): TransferTarget {
  return files.length > 0 && files.every(isMediaFile) ? 'media' : 'document';
}

export function transferRequests(
  files: readonly NativeFile[],
  target: TransferTarget,
  source: TransferSource,
): TransferRequest[] {
  return files.map((file) => ({
    uri: file.uri,
    name: file.name,
    mimeType: file.mimeType || 'application/octet-stream',
    size: file.size,
    target,
    source,
  }));
}
