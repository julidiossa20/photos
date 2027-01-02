import type {
  AndroidReleaseList,
  AndroidReleaseManifest,
} from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Card } from '@photos/ui/Card';
import { ConfirmDialog } from '@photos/ui/ConfirmDialog';
import { Dialog } from '@photos/ui/Dialog';
import { Feedback } from '@photos/ui/Feedback';
import { Icon, type IconName } from '@photos/ui/Icon';
import { StatusBadge } from '@photos/ui/StatusBadge';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  type AndroidBuilderClient,
  AndroidBuilderSetup,
} from './AndroidBuilderSetup';
import { AndroidBuildProgress, jobChip } from './AndroidBuildProgress';
import {
  AndroidIdentityAdmin,
  type AndroidIdentityClient,
} from './AndroidIdentityAdmin';
import {
  AndroidManualPublish,
  type AndroidManualPublishClient,
} from './AndroidManualPublish';
import { AndroidQrCode, shareableUrl } from './AndroidQrCode';
import {
  type AndroidBuilderStatus,
  type AndroidBuildJob,
  activeJob,
} from './androidBuilder';

export interface AndroidReleaseClient
  extends AndroidManualPublishClient,
    AndroidBuilderClient,
    AndroidIdentityClient {
  listAndroidReleases(signal?: AbortSignal): Promise<AndroidReleaseList>;
  androidReleaseDownloadUrl(): string;
  retirePreviousAndroidReleases(): Promise<unknown>;
}

const dateFormat = new Intl.DateTimeFormat('es', {
  dateStyle: 'medium',
  timeStyle: 'short',
});
const formatDate = (value?: string | null) =>
  value ? dateFormat.format(new Date(value)) : '';
const formatSize = (bytes: number) =>
  `${(bytes / 1024 ** 2).toLocaleString('es', { maximumFractionDigits: 1 })} MB`;
const shortFingerprint = (value: string) =>
  `${value.slice(0, 8)}…${value.slice(-8)}`.toUpperCase();
/** A finished job stays visible for a while so its result can be read. */
const resultWindow = 30 * 60_000;

function hostOf(origin?: string | null) {
  try {
    return new URL(origin ?? window.location.origin).host;
  } catch {
    return window.location.host;
  }
}

function RunnerBadge({ status }: { status?: AndroidBuilderStatus }) {
  if (!status?.runner)
    return <StatusBadge tone="neutral">Sin configurar</StatusBadge>;
  return status.runner.connected ? (
    <StatusBadge tone="success">Conectado</StatusBadge>
  ) : (
    <StatusBadge tone="warning">Desconectado</StatusBadge>
  );
}

function Disclosure({
  icon,
  title,
  children,
}: {
  icon: IconName;
  title: string;
  children: ReactNode;
}) {
  return (
    <details className="auth-android-disclosure">
      <summary>
        <span className="auth-android-disclosure-icon">
          <Icon name={icon} />
        </span>
        <span className="auth-android-disclosure-title">{title}</span>
        <span className="auth-android-chevron">
          <Icon name="next" />
        </span>
      </summary>
      <div className="auth-android-disclosure-body">{children}</div>
    </details>
  );
}

function ReleaseEntry({
  title,
  release,
  action,
}: {
  title: string;
  release: AndroidReleaseManifest;
  action?: ReactNode;
}) {
  return (
    <article className="auth-android-entry">
      <h4>
        {title}: {release.versionName}{' '}
        <small>(código {release.versionCode})</small>
      </h4>
      <dl className="auth-settings-facts">
        <dt>Fecha</dt>
        <dd>{formatDate(release.publishedAt)}</dd>
        <dt>Tamaño</dt>
        <dd>{formatSize(release.sizeBytes)}</dd>
        <dt>Firma</dt>
        <dd>
          {release.signerSha256 ? (
            <code title={release.signerSha256}>
              {shortFingerprint(release.signerSha256)}
            </code>
          ) : (
            'Sin datos'
          )}
        </dd>
        <dt>Verificación</dt>
        <dd>
          {release.validation
            ? `Verificada el ${formatDate(release.validation.verifiedAt)}`
            : 'Publicada sin verificación del servidor'}
        </dd>
      </dl>
      {release.releaseNotes.length > 0 && (
        <ul className="auth-android-notes">
          {release.releaseNotes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      {action && <div className="auth-android-actions">{action}</div>}
    </article>
  );
}

/** Administration of this deployment's Android app. */
export function AndroidReleaseAdmin({
  client,
}: {
  client: AndroidReleaseClient;
}) {
  const [releases, setReleases] = useState<AndroidReleaseList>();
  const [builder, setBuilder] = useState<AndroidBuilderStatus>();
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState('');
  const [starting, setStarting] = useState(false);
  const [retiring, setRetiring] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [published, setPublished] = useState(0);
  const refresh = useCallback(() => setGeneration((value) => value + 1), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: generation forces a reload.
  useEffect(() => {
    const controller = new AbortController();
    client.listAndroidReleases(controller.signal).then(setReleases, () => {
      if (!controller.signal.aborted) setReleases({});
    });
    client.getAndroidBuilder(controller.signal).then(setBuilder, () => {
      if (!controller.signal.aborted)
        setProblem('No se pudo consultar el equipo de compilación.');
    });
    return () => controller.abort();
  }, [client, generation]);

  const job = builder?.job ?? undefined;
  const running = activeJob(job);
  useEffect(() => {
    if (!running) return;
    const timer = window.setTimeout(refresh, 2500);
    return () => window.clearTimeout(timer);
  }, [running, refresh]);

  useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(() => setDone(''), 8000);
    return () => window.clearTimeout(timer);
  }, [done]);

  async function start() {
    setProblem('');
    setStarting(true);
    try {
      await client.startAndroidBuild();
      refresh();
    } catch (failure) {
      setProblem(
        failure instanceof Error && failure.message
          ? failure.message
          : 'No se pudo iniciar la generación.',
      );
    } finally {
      setStarting(false);
    }
  }

  async function cancel(target: AndroidBuildJob) {
    setProblem('');
    try {
      await client.cancelAndroidBuild(target.id);
    } catch {
      setProblem('No se pudo cancelar la generación.');
    }
    refresh();
  }

  const current = releases?.current;
  const previous = releases?.previous;
  const downloadUrl = current ? client.androidReleaseDownloadUrl() : undefined;
  const qrUrl =
    downloadUrl && shareableUrl(downloadUrl, builder?.identity.origin);
  const last = builder?.history[0];
  const recent =
    last?.finishedAt && Date.now() - Date.parse(last.finishedAt) < resultWindow
      ? last
      : undefined;
  const shown = job ?? recent;
  const identity = builder?.identity;
  const deployed = builder?.deployed;
  const blocked = !builder
    ? 'Consultando el equipo de compilación…'
    : !builder.runner
      ? 'Configura primero el equipo de compilación en «Configuración avanzada».'
      : undefined;
  const notes = [
    builder?.runner && !builder.runner.connected
      ? 'El equipo de compilación está desconectado: el trabajo esperará a que se encienda.'
      : '',
    deployed && !deployed.revision
      ? 'No se conoce la revisión desplegada: se usará el último cambio aprobado de la rama.'
      : '',
  ].filter(Boolean);

  return (
    <Card className="auth-android-card">
      <header className="auth-android-header">
        <Icon name="phone" />
        <div>
          <h2>Aplicación Android</h2>
          {identity?.displayName && <p>{identity.displayName}</p>}
        </div>
      </header>

      <section className="auth-android-summary" aria-label="Estado actual">
        <div className="auth-android-version">
          <div>
            <span>Versión publicada</span>
            <strong>{current?.versionName ?? '—'}</strong>
          </div>
          {current ? (
            <StatusBadge tone="success">Disponible</StatusBadge>
          ) : (
            <StatusBadge tone="neutral">Sin publicar</StatusBadge>
          )}
        </div>
        <dl>
          <div>
            <dt>Dominio</dt>
            <dd>{hostOf(identity?.origin)}</dd>
          </div>
          <div>
            <dt>Rama</dt>
            <dd>{deployed?.branch ?? 'Desconocida'}</dd>
          </div>
          <div>
            <dt>Firma</dt>
            <dd className={current?.validation ? 'auth-android-ok' : undefined}>
              {!current
                ? '—'
                : current.validation
                  ? 'Verificada'
                  : 'Sin verificar'}
            </dd>
          </div>
          <div>
            <dt>Equipo de compilación</dt>
            <dd>
              <RunnerBadge status={builder} />
            </dd>
          </div>
        </dl>
      </section>

      {shown ? (
        <AndroidBuildProgress
          job={shown}
          cancel={() => cancel(shown)}
          retry={start}
          readLog={() => client.getAndroidBuildLog(shown.id)}
        />
      ) : null}

      {!running && (
        <section
          className="auth-android-build"
          aria-label="Publicar nueva versión"
        >
          <h3>Publicar nueva versión</h3>
          <p>
            Genera, firma y publica Android utilizando la revisión
            correspondiente a este despliegue.
          </p>
          <div className="auth-android-primary">
            <Button
              disabled={Boolean(blocked) || starting}
              onClick={() => void start()}
            >
              <Icon name="archive" />
              {starting ? 'Iniciando…' : 'Generar y publicar APK'}
            </Button>
          </div>
          {blocked && <p className="auth-android-hint">{blocked}</p>}
          {notes.map((note) => (
            <p key={note} className="auth-android-hint">
              {note}
            </p>
          ))}
        </section>
      )}
      {problem && <Feedback error>{problem}</Feedback>}
      {done && <Feedback>{done}</Feedback>}

      {downloadUrl && current && (
        <div className="auth-android-downloads">
          <a
            className="auth-android-button"
            href={downloadUrl}
            download={`photos-${current.versionName}.apk`}
          >
            <Icon name="download" /> Descargar APK
          </a>
          {qrUrl && (
            <Button variant="secondary" onClick={() => setShowQr(true)}>
              <Icon name="phone" /> Instalar desde QR
            </Button>
          )}
        </div>
      )}

      <div className="auth-android-list">
        <Disclosure icon="clock" title="Historial de versiones">
          {current ? (
            <ReleaseEntry title="Actual" release={current} />
          ) : (
            <p>Todavía no hay ninguna versión publicada.</p>
          )}
          {previous && (
            <ReleaseEntry
              title="Anterior"
              release={previous}
              action={
                <Button variant="subtle" onClick={() => setRetiring(true)}>
                  Borrar versión anterior
                </Button>
              }
            />
          )}
          {builder && builder.history.length > 0 && (
            <>
              <h4>Últimas generaciones</h4>
              <ul className="auth-android-history">
                {builder.history.map((entry) => (
                  <li key={entry.id}>
                    <span>{formatDate(entry.createdAt)}</span>
                    <StatusBadge tone={jobChip(entry).tone}>
                      {jobChip(entry).label}
                    </StatusBadge>
                    {entry.versionName && <span>{entry.versionName}</span>}
                    {entry.notice && <small>{entry.notice}</small>}
                    {entry.status === 'failed' && entry.error && (
                      <small>{entry.error}</small>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Disclosure>
        <Disclosure icon="settings" title="Configuración avanzada">
          <details className="auth-android-fields">
            <summary>Equipo de compilación</summary>
            <AndroidBuilderSetup
              client={client}
              status={builder}
              onChange={refresh}
            />
          </details>
          {identity && (
            <details className="auth-android-fields">
              <summary>Identidad de la aplicación</summary>
              <AndroidIdentityAdmin
                client={client}
                identity={identity}
                onChange={refresh}
              />
            </details>
          )}
          <details className="auth-android-fields">
            <summary>Publicación manual de emergencia</summary>
            <AndroidManualPublish
              key={published}
              client={client}
              onPublished={(manifest) => {
                setDone(`Versión ${manifest.versionName} publicada.`);
                setPublished((value) => value + 1);
                refresh();
              }}
            />
          </details>
        </Disclosure>
        <Disclosure icon="help" title="Ayuda">
          <ol className="auth-android-steps">
            <li>
              Configura una vez el equipo de compilación desde «Configuración
              avanzada».
            </li>
            <li>
              Pulsa «Generar y publicar APK». Si el ordenador está apagado, el
              trabajo espera a que lo enciendas.
            </li>
            <li>
              Si alguna etapa falla, la versión publicada no cambia; consulta
              los registros y pulsa «Reintentar».
            </li>
            <li>
              Los teléfonos con esta aplicación detectan la nueva versión y
              ofrecen actualizarla.
            </li>
          </ol>
          <Link to="/help/android">Ver la guía de Photos en Android</Link>
        </Disclosure>
      </div>

      {showQr && qrUrl && (
        <Dialog title="Instalar desde QR" onClose={() => setShowQr(false)}>
          <AndroidQrCode
            url={qrUrl}
            label="Escanéalo con la cámara del teléfono para descargar el APK."
          />
        </Dialog>
      )}
      {retiring && (
        <ConfirmDialog
          title="¿Borrar la versión anterior?"
          message="Se borrará del servidor el APK de la versión anterior. La versión actual sigue disponible, pero ya no podrás volver a la anterior."
          confirmLabel="Borrar"
          danger
          onConfirm={async () => {
            await client.retirePreviousAndroidReleases();
            setDone('Versión anterior borrada.');
            refresh();
          }}
          onClose={() => setRetiring(false)}
        />
      )}
    </Card>
  );
}
