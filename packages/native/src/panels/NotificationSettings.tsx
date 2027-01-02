import { Button } from '@photos/ui/Button';
import { Card } from '@photos/ui/Card';
import { Feedback } from '@photos/ui/Feedback';
import { Switch } from '@photos/ui/Switch';
import { useEffect, useState } from 'react';
import { isNative, nativeErrorCode } from '../plugins/core';
import {
  type NotificationCategories,
  type NotificationCategory,
  PhotosNotifications,
  type ReminderSyncStatus,
} from '../plugins/photosNotifications';
import styles from './Panels.module.css';
import { reminderSyncError, reminderSyncLabel } from './reminderSync';

const storageKey = 'photos-notification-categories';

const categories: [NotificationCategory, string, string][] = [
  ['uploads', 'Cargas', 'Progreso y errores de las cargas.'],
  ['backup', 'Respaldo', 'Avisos del respaldo automático.'],
  ['bills', 'Facturas', 'Vencimientos próximos y atrasados.'],
  ['documents', 'Documentos', 'Documentos que van a caducar.'],
  ['calendar', 'Calendario', 'Eventos del día.'],
  ['updates', 'Actualizaciones', 'Nuevas versiones de la aplicación.'],
];

export const defaultCategories: NotificationCategories = {
  uploads: true,
  backup: true,
  bills: true,
  documents: true,
  calendar: true,
  updates: true,
};

/** The native layer has no getter, so the last choice is remembered here. */
export function storedCategories(): NotificationCategories {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
    return { ...defaultCategories, ...(stored as object) };
  } catch {
    return { ...defaultCategories };
  }
}

/** Notification permission and the categories the person wants to receive. */
export function NotificationSettings() {
  const [granted, setGranted] = useState<boolean>();
  const [selected, setSelected] = useState(storedCategories);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sync, setSync] = useState<ReminderSyncStatus>();
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState('');

  useEffect(() => {
    if (!isNative()) return;
    PhotosNotifications.checkPermission().then(
      ({ granted: value }) => setGranted(value),
      () => setGranted(false),
    );
    // Older app versions lack the status; the line is then simply hidden.
    PhotosNotifications.getSyncStatus().then(setSync, () => undefined);
  }, []);

  if (!isNative()) return null;

  async function syncNow() {
    setSyncing(true);
    setSyncError('');
    try {
      setSync(await PhotosNotifications.syncNow());
    } catch (reason) {
      setSyncError(
        reminderSyncError(nativeErrorCode(reason)) ||
          'No se pudieron sincronizar los recordatorios.',
      );
    } finally {
      setSyncing(false);
    }
  }

  async function request() {
    setBusy(true);
    setError('');
    try {
      const { granted: value } = await PhotosNotifications.requestPermission();
      setGranted(value);
      if (value) {
        await PhotosNotifications.setCategories(selected);
        void syncNow();
      } else
        setError(
          'Las notificaciones están bloqueadas. Puedes permitirlas en los ajustes del teléfono.',
        );
    } catch {
      setError('No se pudo pedir el permiso de notificaciones.');
    } finally {
      setBusy(false);
    }
  }

  async function toggle(category: NotificationCategory, value: boolean) {
    const previous = selected;
    const next = { ...selected, [category]: value };
    setSelected(next);
    setError('');
    try {
      await PhotosNotifications.setCategories(next);
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      setSelected(previous);
      setError('No se pudo guardar la preferencia.');
    }
  }

  return (
    <Card
      title="Notificaciones"
      description="En la pantalla de bloqueo solo se muestra un aviso genérico, sin importes ni nombres."
    >
      <div className={styles.stack}>
        {error && <Feedback error>{error}</Feedback>}
        {granted === false && (
          <>
            <p className={styles.facts}>
              Photos no puede enviarte avisos todavía.
            </p>
            <Button disabled={busy} onClick={() => void request()}>
              Permitir notificaciones
            </Button>
          </>
        )}
        {granted &&
          categories.map(([category, label, description]) => (
            <Switch
              key={category}
              label={label}
              description={description}
              checked={selected[category]}
              onChange={(event) => void toggle(category, event.target.checked)}
            />
          ))}
        {granted && sync && (
          <>
            <p className={styles.facts} aria-live="polite">
              {reminderSyncLabel(sync.lastSyncAt)}
            </p>
            {syncError && <Feedback error>{syncError}</Feedback>}
            <Button disabled={syncing} onClick={() => void syncNow()}>
              {syncing ? 'Sincronizando…' : 'Sincronizar ahora'}
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}
