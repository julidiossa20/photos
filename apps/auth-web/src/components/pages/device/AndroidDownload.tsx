import { ApiError } from '@photos/api-client';
import { ReleaseFacts } from '@photos/native/components/Updates';
import type { AndroidReleaseManifest } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Card } from '@photos/ui/Card';
import { Feedback } from '@photos/ui/Feedback';
import { useEffect, useState } from 'react';
import { AndroidQrCode, shareableUrl } from './AndroidQrCode';

export interface AndroidDownloadClient {
  getAndroidRelease(signal?: AbortSignal): Promise<AndroidReleaseManifest>;
  androidReleaseDownloadUrl(): string;
}

type State =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'hidden' }
  | { kind: 'error' }
  | { kind: 'ready'; manifest: AndroidReleaseManifest };

/**
 * Web card to download the Android APK. With `publicOnly` (sign-in page) it
 * stays hidden unless the server publishes the manifest without a session.
 */
export function AndroidDownload({
  client,
  publicOnly = false,
}: {
  client: AndroidDownloadClient;
  publicOnly?: boolean;
}) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [generation, setGeneration] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: generation forces a reload.
  useEffect(() => {
    const controller = new AbortController();
    client.getAndroidRelease(controller.signal).then(
      (manifest) => setState({ kind: 'ready', manifest }),
      (failure: unknown) => {
        if (controller.signal.aborted) return;
        if (failure instanceof ApiError && failure.status === 404)
          setState({ kind: 'missing' });
        else if (
          failure instanceof ApiError &&
          (failure.status === 401 || failure.status === 403)
        )
          setState({ kind: 'hidden' });
        else setState({ kind: 'error' });
      },
    );
    return () => controller.abort();
  }, [client, generation]);
  if (publicOnly && state.kind !== 'ready') return null;
  if (state.kind === 'hidden') return null;
  const qrUrl =
    state.kind === 'ready'
      ? shareableUrl(client.androidReleaseDownloadUrl())
      : undefined;
  return (
    <Card
      level={publicOnly ? 2 : 3}
      title="Descargar aplicación Android"
      description="Instala Photos en tu teléfono o tableta Android."
    >
      {state.kind === 'loading' && (
        <Feedback>Consultando la última versión…</Feedback>
      )}
      {state.kind === 'missing' && (
        <p>Todavía no hay ninguna versión Android publicada.</p>
      )}
      {state.kind === 'error' && (
        <Feedback error>
          No pudimos consultar la versión Android. Vuelve a intentarlo más
          tarde.
        </Feedback>
      )}
      {state.kind === 'ready' && (
        <div className="auth-android-download">
          <ReleaseFacts manifest={state.manifest} />
          <a
            className="auth-android-button"
            href={client.androidReleaseDownloadUrl()}
            download={`photos-${state.manifest.versionName}.apk`}
          >
            Descargar APK
          </a>
          {qrUrl && (
            <AndroidQrCode
              url={qrUrl}
              label="¿Estás en el ordenador? Escanea el código con el teléfono para descargarla."
            />
          )}
          <h3>Cómo instalarla</h3>
          <ol>
            <li>Abre esta página en el teléfono y toca «Descargar APK».</li>
            <li>
              Si Android lo pide, permite instalar aplicaciones desde el
              navegador («Orígenes desconocidos»).
            </li>
            <li>Abre el archivo descargado y toca «Instalar».</li>
            <li>Abre Photos y escribe la dirección de este servidor.</li>
          </ol>
          {!publicOnly && (
            <div className="auth-android-actions">
              <Button
                variant="secondary"
                onClick={() => {
                  setState({ kind: 'loading' });
                  setGeneration((value) => value + 1);
                }}
              >
                Comprobar actualizaciones
              </Button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
