import type { AndroidReleaseManifest } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Dialog } from '@photos/ui/Dialog';
import { ProgressBar } from '@photos/ui/ProgressBar';
import { useCallback, useEffect, useState } from 'react';
import { nativeServerOrigin } from '../nativeApi';
import { nativeErrorCode, on } from '../plugins/core';
import { PhotosDevice } from '../plugins/photosDevice';
import { PhotosUpdate, type UpdateProgress } from '../plugins/photosUpdate';
import {
  androidVersionLabel,
  formatBytes,
  recordUpdateCheck,
  type UpdateDecision,
  updateCheckDue,
  updateDecision,
} from '../updates';
import styles from './native.module.css';

export interface ReleaseClient {
  getAndroidRelease(signal?: AbortSignal): Promise<AndroidReleaseManifest>;
}

export interface Installed {
  versionName: string;
  versionCode: number;
}

export async function installedVersion(): Promise<Installed> {
  try {
    const { versionName, versionCode } = await PhotosUpdate.getInstalled();
    return { versionName, versionCode };
  } catch {
    const { versionName, versionCode } = await PhotosDevice.getInfo();
    return { versionName, versionCode };
  }
}

export type UpdateCheck =
  | { state: 'idle' | 'checking' }
  | { state: 'error'; message: string }
  | {
      state: 'ready';
      installed: Installed;
      manifest?: AndroidReleaseManifest;
      decision: UpdateDecision;
    };

function isNotFound(error: unknown) {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { status?: unknown }).status === 404
  );
}

export function useUpdateCheck(client: ReleaseClient) {
  const [check, setCheck] = useState<UpdateCheck>({ state: 'idle' });
  const run = useCallback(
    async (signal?: AbortSignal) => {
      setCheck({ state: 'checking' });
      try {
        const installed = await installedVersion();
        let manifest: AndroidReleaseManifest | undefined;
        try {
          manifest = await client.getAndroidRelease(signal);
        } catch (error) {
          if (!isNotFound(error)) throw error;
        }
        const decision = manifest
          ? updateDecision(installed.versionCode, manifest)
          : 'none';
        recordUpdateCheck(decision === 'required');
        if (!signal?.aborted)
          setCheck({ state: 'ready', installed, manifest, decision });
      } catch (error) {
        if (signal?.aborted) return;
        setCheck({
          state: 'error',
          message:
            error instanceof Error && error.message
              ? error.message
              : 'No se pudo comprobar si hay actualizaciones.',
        });
      }
    },
    [client],
  );
  return [check, run] as const;
}

const installErrors: Partial<Record<string, string>> = {
  integrity:
    'El archivo descargado no coincide con la versión publicada. No se ha instalado nada.',
  storage_full: 'No hay espacio suficiente en el teléfono para la descarga.',
  network: 'La descarga se interrumpió. Comprueba la conexión y reintenta.',
  unreachable: 'No pudimos conectar con el servidor. Reintenta más tarde.',
  auth: 'Tu sesión ha caducado. Vuelve a iniciar sesión y reintenta.',
  invalid:
    'La versión publicada no es válida para este teléfono (firma o paquete distinto).',
};

export function useUpdateInstaller() {
  const [progress, setProgress] = useState<UpdateProgress>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [needsPermission, setNeedsPermission] = useState(false);
  useEffect(
    () => on<UpdateProgress>(PhotosUpdate, 'updateProgress', setProgress),
    [],
  );
  async function install(manifest: AndroidReleaseManifest) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    setNeedsPermission(false);
    setProgress(undefined);
    try {
      const { status } = await PhotosUpdate.downloadAndInstall({
        url: new URL(manifest.downloadUrl, nativeServerOrigin).href,
        sha256: manifest.sha256,
        sizeBytes: manifest.sizeBytes,
        versionCode: manifest.versionCode,
        applicationId: manifest.applicationId ?? '',
      });
      if (status === 'permission_required') setNeedsPermission(true);
      else
        setMessage(
          'Se abrió el instalador de Android. Confirma la actualización para terminar.',
        );
    } catch (error) {
      const code = nativeErrorCode(error);
      if (code !== 'cancelled')
        setMessage(
          installErrors[code ?? ''] ??
            'No se pudo descargar la actualización. Vuelve a intentarlo.',
        );
    } finally {
      setBusy(false);
    }
  }
  return { progress, busy, message, needsPermission, install };
}

export function ReleaseFacts({
  installed,
  manifest,
}: {
  installed?: Installed;
  manifest: AndroidReleaseManifest;
}) {
  return (
    <>
      <dl className={styles.facts}>
        {installed && (
          <>
            <dt>Instalada</dt>
            <dd>
              {installed.versionName} ({installed.versionCode})
            </dd>
          </>
        )}
        <dt>Disponible</dt>
        <dd>
          {manifest.versionName} ({manifest.versionCode})
        </dd>
        <dt>Fecha</dt>
        <dd>
          {new Date(manifest.publishedAt).toLocaleDateString('es', {
            dateStyle: 'medium',
          })}
        </dd>
        <dt>Tamaño</dt>
        <dd>{formatBytes(manifest.sizeBytes)}</dd>
        <dt>Requiere</dt>
        <dd>{androidVersionLabel(manifest.minAndroidSdk)} o superior</dd>
      </dl>
      {manifest.releaseNotes.length > 0 && (
        <>
          <h3>Novedades</h3>
          <ul className={styles.notes}>
            {manifest.releaseNotes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function InstallControls({
  manifest,
  installer,
}: {
  manifest: AndroidReleaseManifest;
  installer: ReturnType<typeof useUpdateInstaller>;
}) {
  const { progress, busy, message, needsPermission, install } = installer;
  return (
    <div className={styles.stack}>
      {busy && progress && progress.total > 0 && (
        <ProgressBar
          value={progress.bytes}
          max={progress.total}
          label="Descarga de la actualización"
        />
      )}
      {needsPermission && (
        <div role="alert">
          <p>
            Android necesita que permitas a Photos instalar aplicaciones. Se
            abrirá el ajuste; después:
          </p>
          <ol className={styles.steps}>
            <li>Activa «Permitir de esta fuente».</li>
            <li>Vuelve a Photos.</li>
            <li>Toca de nuevo «Descargar actualización».</li>
          </ol>
        </div>
      )}
      {message && <p role="status">{message}</p>}
      <Button disabled={busy} onClick={() => void install(manifest)}>
        {busy ? 'Descargando…' : 'Descargar actualización'}
      </Button>
    </div>
  );
}

export function UpdateRequired({
  installed,
  manifest,
}: {
  installed: Installed;
  manifest: AndroidReleaseManifest;
}) {
  const installer = useUpdateInstaller();
  return (
    <div
      className={styles.overlay}
      role="dialog"
      aria-modal="true"
      aria-labelledby="native-update-required"
    >
      <div className={styles.overlayCard}>
        <h1 id="native-update-required">Actualiza Photos para continuar</h1>
        <p>
          El servidor ya no admite la versión instalada. Esta actualización es
          necesaria para proteger tus datos y seguir sincronizando.
        </p>
        <ReleaseFacts installed={installed} manifest={manifest} />
        <InstallControls manifest={manifest} installer={installer} />
      </div>
    </div>
  );
}

export function UpdateDialog({
  installed,
  manifest,
  onClose,
}: {
  installed: Installed;
  manifest: AndroidReleaseManifest;
  onClose(): void;
}) {
  const installer = useUpdateInstaller();
  return (
    <Dialog title="Nueva versión disponible" onClose={onClose} sheet>
      <div className={styles.stack}>
        <ReleaseFacts installed={installed} manifest={manifest} />
        <InstallControls manifest={manifest} installer={installer} />
        <Button variant="secondary" onClick={onClose}>
          Ahora no
        </Button>
      </div>
    </Dialog>
  );
}

/** Checks for updates on start (at most once a day unless one is required). */
export function UpdateGate({ client }: { client: ReleaseClient }) {
  const [check, run] = useUpdateCheck(client);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    if (!updateCheckDue()) return;
    const controller = new AbortController();
    void run(controller.signal);
    return () => controller.abort();
  }, [run]);
  if (check.state !== 'ready' || !check.manifest) return null;
  if (check.decision === 'required')
    return (
      <UpdateRequired installed={check.installed} manifest={check.manifest} />
    );
  if (check.decision === 'optional' && !dismissed)
    return (
      <UpdateDialog
        installed={check.installed}
        manifest={check.manifest}
        onClose={() => setDismissed(true)}
      />
    );
  return null;
}

/** Manual check from Configuración → Actualizaciones. */
export function UpdatesPanel({ client }: { client: ReleaseClient }) {
  const [check, run] = useUpdateCheck(client);
  const installer = useUpdateInstaller();
  return (
    <div className={styles.stack}>
      {check.state === 'error' && <p role="alert">{check.message}</p>}
      {check.state === 'ready' && check.decision === 'none' && (
        <p role="status">
          Tienes la última versión ({check.installed.versionName}).
        </p>
      )}
      {check.state === 'ready' &&
        check.manifest &&
        check.decision !== 'none' && (
          <>
            <ReleaseFacts
              installed={check.installed}
              manifest={check.manifest}
            />
            <InstallControls manifest={check.manifest} installer={installer} />
          </>
        )}
      <Button
        variant="secondary"
        disabled={check.state === 'checking'}
        onClick={() => void run()}
      >
        {check.state === 'checking' ? 'Comprobando…' : 'Buscar actualizaciones'}
      </Button>
    </div>
  );
}
