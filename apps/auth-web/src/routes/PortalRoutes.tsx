import {
  isNative,
  moduleOrder,
  modulePaths,
  nativeServerOrigin,
  pickModule,
  readLastModule,
} from '@photos/native';
import {
  applicationIds,
  type FamilyStatus,
  returnApplication,
  safeReturnPath,
} from '@photos/shared';
import { Avatar } from '@photos/ui/Avatar';
import { Button } from '@photos/ui/Button';
import { Feedback } from '@photos/ui/Feedback';
import { Icon } from '@photos/ui/Icon';
import { Panel } from '@photos/ui/Panel';
import { RepresentationBanner } from '@photos/ui/RepresentationBanner';
import { useAppearance } from '@photos/ui/useAppearance';
import { NavigationGroup, WorkspaceRail } from '@photos/ui/WorkspaceNav';
import { lazy, Suspense, useEffect, useState } from 'react';
import {
  Link,
  Route,
  Routes,
  useLocation,
  useSearchParams,
} from 'react-router-dom';
import { ControlCenter } from '../ControlCenter';
import { api, errorMessage } from '../client';

import { AccessForm } from '../components/pages/access/AccessForm';
import { accessIdentities } from '../components/pages/access/accessIdentity';
import { AndroidDownload } from '../components/pages/device/AndroidDownload';
import { DeviceSettings } from '../components/pages/device/DeviceSettings';
import { ServerSetup } from '../components/pages/device/ServerSetup';
import { ApplicationPortal } from '../components/pages/portal/ApplicationPortal';
import { RepresentationChooser } from '../components/pages/portal/RepresentationChooser';
import { AccountProfile } from '../components/pages/profile/AccountProfile';
import { usePortalSession } from '../hooks/usePortalSession';
import { browser, claimReturn } from '../navigation';

const HelpPage = lazy(() => import('../help/HelpPage'));

/** Where the Android app goes after signing in without a return path. */
export function nativeLanding() {
  return modulePaths[
    pickModule(readLastModule(nativeServerOrigin), moduleOrder)
  ];
}

function signInExtra() {
  if (!isNative()) return <AndroidDownload client={api} publicOnly />;
  return (
    <details className="auth-server-switch">
      <summary>Servidor: {nativeServerOrigin}</summary>
      <ServerSetup current={nativeServerOrigin} />
    </details>
  );
}

function mayOpen(path: string, family: FamilyStatus) {
  const application = returnApplication(path);
  if (!application) return true;
  return family.applications?.includes(application) ?? application === 'photos';
}

export function PortalRoutes() {
  const [theme, setTheme] = useAppearance();
  const [params] = useSearchParams();
  const view = params.get('view');
  const { pathname } = useLocation();
  const showingHelp = pathname === '/help' || pathname.startsWith('/help/');
  const { user, family, loading, error, setError, sessionChange } =
    usePortalSession();
  const [chooser, setChooser] = useState(false);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [person, setPerson] = useState('');
  const signedIn = !!user && !user.passwordTemporary;
  const control =
    view &&
    ['control', 'accounts', 'storage', 'activity', 'backups'].includes(view)
      ? view
      : undefined;
  const returnPath = safeReturnPath(
    params.get('return'),
    window.location.origin,
  );
  const returnTarget = returnApplication(returnPath);
  const returnApp = applicationIds.find(
    (id) =>
      (id === params.get('return') || id === returnTarget) &&
      family?.applications?.includes(id),
  );
  const following =
    signedIn &&
    !!family &&
    !!returnPath &&
    !view &&
    !showingHelp &&
    mayOpen(returnPath, family);
  const [returnBlocked, setReturnBlocked] = useState(false);
  useEffect(() => {
    if (!following || !returnPath) return;
    if (claimReturn(returnPath)) browser.replace(returnPath);
    else setReturnBlocked(true);
  }, [following, returnPath]);
  const active = (value: string) =>
    value === (showingHelp ? 'help' : (view ?? 'applications'))
      ? ('page' as const)
      : undefined;
  if (loading || (following && !returnBlocked))
    return (
      <main className="auth-checking">
        <p role="status">
          {loading ? 'Comprobando la sesión…' : 'Abriendo la aplicación…'}
        </p>
      </main>
    );
  if (!user)
    return (
      <AccessForm
        key={view}
        register={view === 'register'}
        identity={accessIdentities[returnTarget ?? 'portal']}
        returnPath={returnPath}
        problem={error}
        extra={signInExtra()}
        complete={() => {
          const next = new URLSearchParams();
          const target =
            returnPath ?? (isNative() && !view ? nativeLanding() : undefined);
          if (target) next.set('return', target);
          browser.replace(
            showingHelp
              ? window.location.href
              : `/auth/${next.size ? `?${next}` : ''}`,
          );
        }}
      />
    );
  return (
    <>
      <header className="auth-top">
        <Link to="/">
          <span className="portal-mark">
            <Icon name="home" />
          </span>{' '}
          Mi espacio familiar
        </Link>
        {user && (
          <nav aria-label="Cuenta">
            <Link to="/" className="auth-mobile-link">
              Aplicaciones
            </Link>
            {family?.admin && (
              <Link to="/?view=control" className="auth-mobile-link">
                Centro de control
              </Link>
            )}
            <Link
              to="/help?section=account"
              aria-label="Ayuda"
              className="portal-icon-link"
            >
              <Icon name="help" />
            </Link>
            <details className="auth-account-menu">
              <summary aria-label="Opciones de cuenta">
                <Avatar name={family?.represented?.name ?? user.name} />
              </summary>
              <div>
                {!family?.represented && (
                  <Link
                    to="/?view=profile"
                    onClick={(event) => {
                      const menu = event.currentTarget.closest('details');
                      if (menu) menu.open = false;
                    }}
                  >
                    Perfil
                  </Link>
                )}
                <Link
                  to="/?view=settings"
                  onClick={(event) => {
                    const menu = event.currentTarget.closest('details');
                    if (menu) menu.open = false;
                  }}
                >
                  Configuración
                </Link>
                {!isNative() && (
                  <Link
                    to="/?view=settings#aplicacion"
                    onClick={(event) => {
                      const menu = event.currentTarget.closest('details');
                      if (menu) menu.open = false;
                    }}
                  >
                    Descargar aplicación Android
                  </Link>
                )}
                <label>
                  Apariencia{' '}
                  <select
                    value={theme}
                    onChange={(event) => setTheme(event.currentTarget.value)}
                  >
                    <option value="system">Sistema</option>
                    <option value="light">Claro</option>
                    <option value="dark">Oscuro</option>
                  </select>
                </label>
                <Button
                  variant="secondary"
                  onClick={() => void sessionChange(() => api.logout())}
                >
                  Cerrar sesión
                </Button>
              </div>
            </details>
          </nav>
        )}
      </header>
      {family?.represented && (
        <RepresentationBanner
          name={family.represented.name}
          leave={() => void sessionChange(() => api.setFamilyMode(false))}
        />
      )}
      <div className={signedIn ? 'auth-shell' : 'auth-shell auth-shell-entry'}>
        {signedIn && (
          <WorkspaceRail label="Mi espacio familiar">
            <NavigationGroup label="Mi espacio">
              <Link to="/" aria-current={active('applications')}>
                <Icon name="albums" /> Aplicaciones
              </Link>
              {!family?.represented && (
                <Link to="/?view=profile" aria-current={active('profile')}>
                  <Icon name="person" /> Mi cuenta
                </Link>
              )}
              <Link to="/?view=settings" aria-current={active('settings')}>
                <Icon name="settings" /> Configuración
              </Link>
              <Link to="/help?section=account" aria-current={active('help')}>
                <Icon name="help" /> Centro de ayuda
              </Link>
            </NavigationGroup>
            {family?.admin && (
              <NavigationGroup label="Administración">
                <Link to="/?view=control" aria-current={active('control')}>
                  <Icon name="settings" /> Centro de control
                </Link>
                <Link to="/?view=accounts" aria-current={active('accounts')}>
                  <Icon name="person" /> Usuarios y permisos
                </Link>
                <Link to="/?view=storage" aria-current={active('storage')}>
                  <Icon name="folder" /> Almacenamiento
                </Link>
                <Link to="/?view=backups" aria-current={active('backups')}>
                  <Icon name="archive" /> Respaldos
                </Link>
                <Link to="/?view=activity" aria-current={active('activity')}>
                  <Icon name="clock" /> Actividad
                </Link>
              </NavigationGroup>
            )}
          </WorkspaceRail>
        )}
        <main className="auth-main">
          {error && <Feedback error>{error}</Feedback>}
          {user.passwordTemporary ||
          (view === 'profile' && !family?.represented) ? (
            <AccountProfile user={user} returnApp={returnApp} />
          ) : view === 'settings' ? (
            <DeviceSettings
              theme={theme}
              setTheme={setTheme}
              represented={!!family?.represented}
              admin={!!family?.admin}
              logout={() => void sessionChange(() => api.logout())}
            />
          ) : showingHelp ? (
            <Routes>
              <Route
                path="help/:article?"
                element={
                  <Suspense fallback={<p role="status">Cargando la ayuda…</p>}>
                    <HelpPage
                      portal
                      allowDestination={(path) => {
                        if (path.startsWith('/auth/'))
                          return !family?.represented;
                        if (path.startsWith('/documents/'))
                          return !!family?.applications?.includes('documents');
                        if (path.startsWith('/home/'))
                          return !!family?.applications?.includes('home');
                        return (
                          !!family?.applications?.includes('photos') &&
                          (!!family.admin ||
                            ![
                              '/library/organize',
                              '/library/tags',
                              '/library/storage',
                            ].includes(path))
                        );
                      }}
                    />
                  </Suspense>
                }
              />
            </Routes>
          ) : control ? (
            family?.admin ? (
              <ControlCenter
                key={control}
                view={control}
                currentUser={user.id}
                represent={(id) =>
                  sessionChange(() => api.setFamilyMode(false, id))
                }
              />
            ) : (
              <Panel>
                <h1>Centro de control</h1>
                <p>
                  {family?.canSwitch && !family.represented
                    ? 'Activa el modo administrador para gestionar el espacio familiar.'
                    : 'Esta vista está reservada a la administración.'}
                </p>
                {family?.canSwitch && !family.represented && (
                  <Button
                    onClick={() =>
                      void sessionChange(
                        () => api.setFamilyMode(true),
                        '/auth/?view=control',
                      )
                    }
                  >
                    Activar modo administrador
                  </Button>
                )}
              </Panel>
            )
          ) : (
            <ApplicationPortal
              user={user}
              family={family}
              toggleAdmin={() =>
                void sessionChange(() => api.setFamilyMode(!family?.admin))
              }
              chooseAccount={() => {
                setChooser(true);
                void api
                  .familyModeAccounts('')
                  .then(setPeople, (failure) =>
                    setError(errorMessage(failure)),
                  );
              }}
            />
          )}
        </main>
      </div>
      {chooser && (
        <RepresentationChooser
          people={people}
          person={person}
          setPerson={setPerson}
          close={() => setChooser(false)}
          represent={(id) =>
            void sessionChange(() => api.setFamilyMode(false, id))
          }
        />
      )}
    </>
  );
}
