import {
  isNative,
  type LockState,
  nativeErrorCode,
  nativeServerOrigin,
  PhotosDevice,
  SecureSession,
} from '@photos/native';
import { UpdatesPanel } from '@photos/native/components/Updates';
import { Button } from '@photos/ui/Button';
import { Card } from '@photos/ui/Card';
import { Feedback } from '@photos/ui/Feedback';
import { SelectField } from '@photos/ui/SelectField';
import { Switch } from '@photos/ui/Switch';
import { lazy, type ReactNode, Suspense, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../client';
import { AndroidDownload } from './AndroidDownload';
import { AndroidReleaseAdmin } from './AndroidReleaseAdmin';
import { ServerSetup } from './ServerSetup';

const panels = () => import('@photos/native/panels');
const BackupSettings = lazy(() =>
  panels().then((module) => ({ default: module.BackupSettings })),
);
const TransfersPanel = lazy(() =>
  panels().then((module) => ({ default: module.TransfersPanel })),
);
const StorageUsage = lazy(() =>
  panels().then((module) => ({ default: module.StorageUsage })),
);
const NotificationSettings = lazy(() =>
  panels().then((module) => ({ default: module.NotificationSettings })),
);

function Loading({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<Feedback>Cargando…</Feedback>}>{children}</Suspense>
  );
}

/** Optional biometric lock kept by the native session store. */
export function BiometricSetting({
  session = SecureSession,
}: {
  session?: Pick<typeof SecureSession, 'getLockState' | 'setBiometricLock'>;
}) {
  const [state, setState] = useState<LockState>();
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void session
      .getLockState()
      .then(setState, () =>
        setProblem('No se pudo consultar el bloqueo biométrico.'),
      );
  }, [session]);
  if (!state && !problem)
    return <Feedback>Consultando el dispositivo…</Feedback>;
  return (
    <>
      {state && !state.available && (
        <p>
          Este dispositivo no tiene huella, rostro o bloqueo de pantalla
          configurado. Configúralo en los ajustes de Android para usarlo aquí.
        </p>
      )}
      {state && (
        <Switch
          label="Pedir huella o bloqueo de pantalla al abrir Photos"
          description="Se pide al abrir la app y al volver a ella tras un rato en segundo plano."
          checked={state.enabled}
          disabled={busy || !state.available}
          onChange={(event) => {
            const enabled = event.currentTarget.checked;
            setBusy(true);
            setProblem('');
            session
              .setBiometricLock({ enabled })
              .then(() => session.getLockState())
              .then(setState, (failure: unknown) =>
                setProblem(
                  nativeErrorCode(failure) === 'cancelled'
                    ? 'Se canceló la verificación; el ajuste no cambió.'
                    : 'No se pudo cambiar el bloqueo biométrico.',
                ),
              )
              .finally(() => setBusy(false));
          }}
        />
      )}
      {problem && <Feedback error>{problem}</Feedback>}
    </>
  );
}

function About() {
  const [info, setInfo] = useState<{
    versionName: string;
    versionCode: number;
    gitRevision?: string;
  } | null>();
  useEffect(() => {
    if (!isNative()) return setInfo(null);
    void PhotosDevice.getInfo().then(setInfo, () => setInfo(null));
  }, []);
  if (info === undefined) return <Feedback>Consultando la versión…</Feedback>;
  return (
    <dl className="auth-settings-facts">
      <dt>Aplicación</dt>
      <dd>{info ? 'Photos para Android' : 'Photos web'}</dd>
      {info && (
        <>
          <dt>Versión</dt>
          <dd>
            {info.versionName} (código {info.versionCode})
          </dd>
          {info.gitRevision && (
            <>
              <dt>Revisión</dt>
              <dd>
                <code>{info.gitRevision.slice(0, 12)}</code>
              </dd>
            </>
          )}
        </>
      )}
      {nativeServerOrigin && (
        <>
          <dt>Servidor</dt>
          <dd>{nativeServerOrigin}</dd>
        </>
      )}
    </dl>
  );
}

/**
 * Configuración: account shortcuts, device options inside the Android app and
 * the Android download on the web. Account preferences stay in Mi cuenta.
 */
export function DeviceSettings({
  theme,
  setTheme,
  represented,
  admin = false,
  logout,
}: {
  theme: string;
  setTheme(value: string): void;
  represented: boolean;
  /** Administration mode: publishes the Android app instead of only downloading it. */
  admin?: boolean;
  logout(): void;
}) {
  const native = isNative();
  return (
    <div className="auth-settings">
      <h1>Configuración</h1>
      <nav
        aria-label="Secciones de configuración"
        className="auth-settings-index"
      >
        <a href="#cuenta">Cuenta</a>
        {native && <a href="#almacenamiento">Almacenamiento</a>}
        <a href="#preferencias">Preferencias</a>
        <a href="#aplicacion">Aplicación</a>
      </nav>
      <section id="cuenta" aria-labelledby="cuenta-title">
        <h2 id="cuenta-title">Cuenta</h2>
        {!represented && (
          <Card level={3} title="Mi perfil">
            <p>Nombre, contraseña y sesiones abiertas.</p>
            <Link to="/?view=profile">Abrir Mi perfil</Link>
          </Card>
        )}
        {native && (
          <Card level={3} title="Seguridad y biometría">
            <BiometricSetting />
          </Card>
        )}
      </section>
      {native && (
        <section id="almacenamiento" aria-labelledby="almacenamiento-title">
          <h2 id="almacenamiento-title">Almacenamiento y sincronización</h2>
          <Loading>
            <BackupSettings />
            <TransfersPanel />
            <StorageUsage />
          </Loading>
        </section>
      )}
      <section id="preferencias" aria-labelledby="preferencias-title">
        <h2 id="preferencias-title">Preferencias</h2>
        {native && (
          <Loading>
            <NotificationSettings />
          </Loading>
        )}
        <Card level={3} title="Apariencia">
          <SelectField
            label="Tema"
            value={theme}
            onChange={(event) => setTheme(event.currentTarget.value)}
          >
            <option value="system">Seguir al sistema</option>
            <option value="light">Claro</option>
            <option value="dark">Oscuro</option>
          </SelectField>
        </Card>
        {native && (
          <Card level={3} title="Conexión con el servidor">
            <ServerSetup
              current={nativeServerOrigin}
              leave={() => api.logout()}
            />
          </Card>
        )}
      </section>
      <section id="aplicacion" aria-labelledby="aplicacion-title">
        <h2 id="aplicacion-title">Aplicación</h2>
        {native ? (
          <Card level={3} title="Actualizaciones">
            <UpdatesPanel client={api} />
          </Card>
        ) : admin ? (
          <AndroidReleaseAdmin client={api} />
        ) : (
          <AndroidDownload client={api} />
        )}
        <Card level={3} title="Acerca de Photos">
          <About />
        </Card>
        <Card level={3} title="Ayuda">
          <p>Guías paso a paso para cada aplicación.</p>
          <Link to="/help?section=account">Abrir el centro de ayuda</Link>
        </Card>
      </section>
      <Button variant="secondary" onClick={logout}>
        Cerrar sesión
      </Button>
    </div>
  );
}
