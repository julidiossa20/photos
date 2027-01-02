import type { ApiError } from '@photos/api-client';
import { Button } from '@photos/ui/Button';
import { ConfirmDialog } from '@photos/ui/ConfirmDialog';
import { Feedback } from '@photos/ui/Feedback';
import { useEffect, useState } from 'react';
import type {
  AndroidBuilderPairing,
  AndroidBuilderStatus,
  AndroidBuildJob,
} from './androidBuilder';

export interface AndroidBuilderClient {
  getAndroidBuilder(signal?: AbortSignal): Promise<AndroidBuilderStatus>;
  createAndroidBuilderPairing(): Promise<AndroidBuilderPairing>;
  startAndroidBuild(): Promise<AndroidBuildJob>;
  cancelAndroidBuild(id: string): Promise<unknown>;
  getAndroidBuildLog(id: string): Promise<string>;
  revokeAndroidBuilder(): Promise<unknown>;
}

const timeFormat = new Intl.DateTimeFormat('es', { timeStyle: 'short' });
const dateFormat = new Intl.DateTimeFormat('es', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

/** Pairs the build computer with a one-time code, or revokes it. */
export function AndroidBuilderSetup({
  client,
  status,
  onChange,
}: {
  client: AndroidBuilderClient;
  status?: AndroidBuilderStatus;
  onChange(): void;
}) {
  const [pairing, setPairing] = useState<
    AndroidBuilderPairing & { requestedAt: string }
  >();
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const runner = status?.runner;
  const origin = status?.identity.origin ?? window.location.origin;
  const paired = pairing && runner && runner.pairedAt >= pairing.requestedAt;

  useEffect(() => {
    if (!pairing || paired || Date.now() > Date.parse(pairing.expiresAt))
      return;
    const timer = window.setTimeout(onChange, 3000);
    return () => window.clearTimeout(timer);
  });
  useEffect(() => {
    if (paired) setPairing(undefined);
  }, [paired]);

  async function pair() {
    setProblem('');
    setBusy(true);
    try {
      const requestedAt = new Date().toISOString();
      setPairing({
        ...(await client.createAndroidBuilderPairing()),
        requestedAt,
      });
    } catch (failure) {
      setProblem(
        (failure as ApiError | Error).message ||
          'No se pudo crear el código de emparejamiento.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-android-builder">
      {runner ? (
        <dl className="auth-settings-facts">
          <dt>Equipo</dt>
          <dd>{runner.name}</dd>
          <dt>Estado</dt>
          <dd>{runner.connected ? 'Conectado' : 'Desconectado'}</dd>
          <dt>Última conexión</dt>
          <dd>
            {runner.lastSeenAt
              ? dateFormat.format(new Date(runner.lastSeenAt))
              : 'Nunca'}
          </dd>
          <dt>Versión del asistente</dt>
          <dd>{runner.helperVersion ?? 'Desconocida'}</dd>
        </dl>
      ) : (
        <p>
          El equipo de compilación es tu ordenador de confianza: genera y firma
          el APK con tus claves, que nunca se envían al servidor.
        </p>
      )}
      {pairing ? (
        <div className="auth-android-pairing">
          <p>
            Código de emparejamiento (caduca a las{' '}
            {timeFormat.format(new Date(pairing.expiresAt))}):
          </p>
          <strong className="auth-android-code">{pairing.code}</strong>
          <p>En el ordenador, dentro de la carpeta del proyecto, ejecuta:</p>
          <pre>
            <code>
              npm run android:builder -- pair {origin} {pairing.code}
            </code>
          </pre>
          <p>
            Después deja el asistente abierto con{' '}
            <code>npm run android:builder -- run</code>.
          </p>
        </div>
      ) : null}
      {problem && <Feedback error>{problem}</Feedback>}
      <div className="auth-android-actions">
        <Button variant="secondary" disabled={busy} onClick={() => void pair()}>
          {runner ? 'Emparejar otro equipo' : 'Crear código de emparejamiento'}
        </Button>
        {runner && (
          <Button variant="subtle" onClick={() => setRevoking(true)}>
            Desconectar equipo
          </Button>
        )}
      </div>
      {revoking && (
        <ConfirmDialog
          title="¿Desconectar el equipo de compilación?"
          message="El equipo dejará de poder generar y publicar versiones hasta que lo vuelvas a emparejar. La versión publicada no cambia."
          confirmLabel="Desconectar"
          danger
          onConfirm={async () => {
            await client.revokeAndroidBuilder();
            setPairing(undefined);
            onChange();
          }}
          onClose={() => setRevoking(false)}
        />
      )}
    </div>
  );
}
