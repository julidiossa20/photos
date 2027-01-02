import type { NativeErrorCode } from '../plugins/core';

const minute = 60_000;
const timeFormat = new Intl.DateTimeFormat('es', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

/** Text for the last successful background sync of reminders. */
export function reminderSyncLabel(
  lastSyncAt: string | null | undefined,
  now = Date.now(),
) {
  const time = lastSyncAt ? Date.parse(lastSyncAt) : Number.NaN;
  if (!Number.isFinite(time)) return 'Última sincronización: nunca';
  const elapsed = now - time;
  if (elapsed >= 0 && elapsed < minute)
    return 'Última sincronización: hace un momento';
  if (elapsed >= 0 && elapsed < 60 * minute)
    return `Última sincronización: hace ${Math.floor(elapsed / minute)} min`;
  return `Última sincronización: ${timeFormat.format(time)}`;
}

/** Explains a failed sync in everyday words. */
export function reminderSyncError(code: NativeErrorCode | null | undefined) {
  if (!code) return '';
  if (code === 'not_found')
    return 'Este servidor todavía no ofrece la sincronización en segundo plano. Los recordatorios se preparan al abrir Inicio.';
  if (code === 'auth')
    return 'Vuelve a iniciar sesión para sincronizar los recordatorios.';
  if (['network', 'dns', 'tls', 'unreachable', 'server'].includes(code))
    return 'No se pudo contactar con el servidor. Se volverá a intentar automáticamente.';
  return 'No se pudieron sincronizar los recordatorios.';
}
