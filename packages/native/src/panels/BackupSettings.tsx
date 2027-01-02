import { Button } from '@photos/ui/Button';
import { Card } from '@photos/ui/Card';
import { ConfirmDialog } from '@photos/ui/ConfirmDialog';
import { Feedback } from '@photos/ui/Feedback';
import { Switch } from '@photos/ui/Switch';
import { useEffect, useState } from 'react';
import { isNative } from '../plugins/core';
import {
  type BackupFolder,
  type BackupStatus,
  PhotosBackup,
} from '../plugins/photosBackup';
import {
  type BackupChoice,
  backupProblem,
  choiceFromStatus,
  confirmationText,
  defaultBackupChoice,
  nativeConfiguration,
  needsEstimate,
} from './backupRules';
import styles from './Panels.module.css';
import { TransferSummary, TransfersPanel } from './TransfersPanel';
import { useTransferQueue } from './useTransferQueue';

type Folder = BackupFolder & { count: number };

const dateFormat = new Intl.DateTimeFormat('es-ES', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

function lastSync(value: BackupStatus['lastSyncAt']) {
  if (value === null || value === undefined || value === '') return 'Nunca';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Nunca' : dateFormat.format(date);
}

/**
 * Automatic backup of the phone library. Nothing is sent until the person
 * enables it, and backing up existing files always shows an estimate first.
 */
export function BackupSettings() {
  const [status, setStatus] = useState<BackupStatus>();
  const [choice, setChoice] = useState<BackupChoice>(defaultBackupChoice);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [estimate, setEstimate] = useState<{ count: number; bytes: number }>();
  const [activity, setActivity] = useState(false);
  const queue = useTransferQueue('media');

  async function load() {
    try {
      const current = await PhotosBackup.getStatus();
      setStatus(current);
      if (current.enabled) setChoice(choiceFromStatus(current));
    } catch {
      setError('No se pudo leer el estado del respaldo.');
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: load once on mount
  useEffect(() => {
    if (isNative()) void load();
  }, []);

  if (!isNative()) return null;

  const update = (patch: Partial<BackupChoice>) =>
    setChoice((current) => ({ ...current, ...patch }));

  async function start() {
    setBusy(true);
    setError('');
    try {
      const permission = await PhotosBackup.requestPermissions();
      if (!permission.granted && !permission.partial) {
        setError(
          'Photos necesita permiso para leer tus fotos y vídeos. Puedes darlo en los ajustes del teléfono.',
        );
        return;
      }
      if (permission.partial)
        setNotice(
          'Solo diste acceso a algunas fotos: se respaldarán únicamente las que elegiste.',
        );
      else if (permission.location === false)
        setNotice(
          'Sin permiso de ubicación de fotos, Android quita la ubicación GPS de las copias. Puedes darlo en los ajustes del teléfono.',
        );
      const { folders: found } = await PhotosBackup.listFolders();
      setFolders(found);
      setEditing(true);
    } catch {
      setError('No se pudo preparar el respaldo.');
    } finally {
      setBusy(false);
    }
  }

  async function save(enabled: boolean) {
    setBusy(true);
    setError('');
    try {
      await PhotosBackup.configure(nativeConfiguration(choice, enabled));
      setEditing(false);
      setEstimate(undefined);
      setNotice(enabled ? 'Respaldo guardado.' : 'Respaldo desactivado.');
      await load();
    } catch {
      setError('No se pudo guardar la configuración del respaldo.');
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    const problem = backupProblem(choice);
    if (problem) {
      setError(problem);
      return;
    }
    if (!needsEstimate(choice)) return save(true);
    setBusy(true);
    setError('');
    try {
      setEstimate(
        await PhotosBackup.estimate({
          photos: choice.photos,
          videos: choice.videos,
          folders: choice.folders,
          includeExisting: true,
        }),
      );
    } catch {
      setError('No se pudo calcular cuántos archivos hay que respaldar.');
    } finally {
      setBusy(false);
    }
  }

  async function syncNow() {
    setBusy(true);
    setError('');
    try {
      await PhotosBackup.syncNow();
      setNotice('Sincronización iniciada.');
      await load();
    } catch {
      setError('No se pudo iniciar la sincronización.');
    } finally {
      setBusy(false);
    }
  }

  const enabled = Boolean(status?.enabled);
  const paused = queue.summary.phase === 'paused';
  const toggleFolder = (folder: Folder, checked: boolean) =>
    update({
      folders: checked
        ? [...choice.folders, { id: folder.id, name: folder.name }]
        : choice.folders.filter((item) => item.id !== folder.id),
    });

  return (
    <Card
      title="Respaldo automático"
      description="Sube las fotos y los vídeos del teléfono a Photos. Nunca borra archivos del teléfono."
    >
      <div className={styles.stack}>
        {error && <Feedback error>{error}</Feedback>}
        {notice && <Feedback>{notice}</Feedback>}
        {!enabled && !editing && (
          <>
            <p className={styles.facts}>
              El respaldo está desactivado. Al activarlo podrás elegir qué se
              sube y cuándo.
            </p>
            <div className={styles.row}>
              <Button disabled={busy} onClick={() => void start()}>
                Activar respaldo
              </Button>
            </div>
          </>
        )}
        {editing && (
          <form
            className={styles.stack}
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <Switch
              label="Fotografías"
              checked={choice.photos}
              onChange={(event) => update({ photos: event.target.checked })}
            />
            <Switch
              label="Vídeos"
              description="Los vídeos ocupan más espacio y datos."
              checked={choice.videos}
              onChange={(event) => update({ videos: event.target.checked })}
            />
            <Switch
              label="Solo con Wi-Fi"
              checked={choice.wifiOnly}
              onChange={(event) => update({ wifiOnly: event.target.checked })}
            />
            {!choice.wifiOnly && (
              <Switch
                label="Permitir datos móviles"
                description="Puede consumir tu tarifa de datos."
                checked={choice.allowCellular}
                onChange={(event) =>
                  update({ allowCellular: event.target.checked })
                }
              />
            )}
            <Switch
              label="Solo mientras se carga"
              checked={choice.chargingOnly}
              onChange={(event) =>
                update({ chargingOnly: event.target.checked })
              }
            />
            <Switch
              label="Incluir archivos anteriores"
              description="Si está desactivado, solo se respaldan las fotos y vídeos nuevos."
              checked={choice.includeExisting}
              onChange={(event) =>
                update({ includeExisting: event.target.checked })
              }
            />
            {folders.length > 0 && (
              <fieldset className={styles.folders}>
                <legend>Carpetas</legend>
                <p className={styles.facts}>
                  Si no eliges ninguna, se respaldan todas.
                </p>
                {folders.map((folder) => (
                  <label key={folder.id} className={styles.check}>
                    <input
                      type="checkbox"
                      checked={choice.folders.some(
                        (item) => item.id === folder.id,
                      )}
                      onChange={(event) =>
                        toggleFolder(folder, event.target.checked)
                      }
                    />
                    <span>
                      {folder.name} ({folder.count.toLocaleString('es')})
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
            <div className={styles.row}>
              <Button type="submit" disabled={busy}>
                {enabled ? 'Guardar cambios' : 'Activar respaldo'}
              </Button>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setEditing(false);
                  if (status?.enabled) setChoice(choiceFromStatus(status));
                }}
              >
                Cancelar
              </Button>
            </div>
          </form>
        )}
        {enabled && status && !editing && (
          <>
            <dl className={styles.counts}>
              <div>
                <dt>Respaldados</dt>
                <dd>{status.counts.backedUp.toLocaleString('es')}</dd>
              </div>
              <div>
                <dt>Pendientes</dt>
                <dd>{status.counts.pending.toLocaleString('es')}</dd>
              </div>
              <div>
                <dt>Errores</dt>
                <dd>{status.counts.failed.toLocaleString('es')}</dd>
              </div>
            </dl>
            <p className={styles.facts}>
              Última sincronización: {lastSync(status.lastSyncAt)}
            </p>
            <TransferSummary queue={queue} />
            <div className={styles.row}>
              <Button disabled={busy} onClick={() => void syncNow()}>
                Sincronizar ahora
              </Button>
              <Button
                variant="secondary"
                onClick={() => void (paused ? queue.resume() : queue.pause())}
              >
                {paused ? 'Reanudar' : 'Pausar'}
              </Button>
              <Button
                variant="secondary"
                aria-expanded={activity}
                onClick={() => setActivity((value) => !value)}
              >
                {activity ? 'Ocultar actividad' : 'Ver actividad'}
              </Button>
              <Button
                variant="subtle"
                disabled={busy}
                onClick={() => void start()}
              >
                Cambiar ajustes
              </Button>
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => void save(false)}
              >
                Desactivar
              </Button>
            </div>
            {activity && <TransfersPanel target="media" title="Actividad" />}
          </>
        )}
      </div>
      {estimate && (
        <ConfirmDialog
          title="Respaldar archivos anteriores"
          message={confirmationText(estimate)}
          confirmLabel="Respaldar"
          onConfirm={() => save(true)}
          onClose={() => setEstimate(undefined)}
        />
      )}
    </Card>
  );
}
