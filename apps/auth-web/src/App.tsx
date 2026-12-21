import { ApiError } from '@photos/api-client';
import {
  applicationDetails,
  applicationIds,
  type FamilyStatus,
  formIssues,
  loginSchema,
  registerSchema,
  type UserProfile,
} from '@photos/shared';
import { AccountSessions } from '@photos/ui/AccountSessions';
import { Avatar } from '@photos/ui/Avatar';
import { Button } from '@photos/ui/Button';
import { Dialog } from '@photos/ui/Dialog';
import { Feedback } from '@photos/ui/Feedback';
import { showFieldErrors } from '@photos/ui/formFeedback';
import { Icon, type IconName } from '@photos/ui/Icon';
import { InputField } from '@photos/ui/InputField';
import { Panel } from '@photos/ui/Panel';
import { PasswordChangeForm } from '@photos/ui/PasswordChangeForm';
import { RepresentationBanner } from '@photos/ui/RepresentationBanner';
import { useAppearance } from '@photos/ui/useAppearance';
import { NavigationGroup, WorkspaceRail } from '@photos/ui/WorkspaceNav';
import {
  type FormEvent,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useState,
} from 'react';
import {
  Link,
  Route,
  Routes,
  useLocation,
  useSearchParams,
} from 'react-router-dom';
import { ControlCenter } from './ControlCenter';
import { api, errorMessage } from './client';

const HelpPage = lazy(() => import('./help/HelpPage'));

const contextEvent = 'photos-family-context-change';

function AccessForm({
  register,
  complete,
}: {
  register: boolean;
  complete(): void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [show, setShow] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    setError('');
    setNotice('');
    setFieldErrors({});
    setBusy(true);
    try {
      if (register) {
        const parsed = registerSchema.safeParse(values);
        if (!parsed.success) {
          setFieldErrors(
            showFieldErrors(form, formIssues(parsed.error.issues)),
          );
          return;
        }
        const credentials = parsed.data;
        await api.register(credentials);
        try {
          await api.login({
            email: credentials.email,
            password: credentials.password,
          });
        } catch (failure) {
          if (
            failure instanceof ApiError &&
            ['ACCOUNT_INACTIVE', 'UNAUTHORIZED'].includes(failure.code)
          ) {
            setNotice(
              'Solicitud recibida. Cuando se apruebe, podrás iniciar sesión.',
            );
            return;
          }
          throw failure;
        }
      } else {
        const parsed = loginSchema.safeParse(values);
        if (!parsed.success) {
          setFieldErrors(
            showFieldErrors(form, formIssues(parsed.error.issues)),
          );
          return;
        }
        await api.login(parsed.data);
      }
      complete();
    } catch (failure) {
      setError(
        failure instanceof ApiError
          ? failure.message
          : 'Revisa los datos de acceso.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-welcome">
      <img
        className="auth-welcome-image"
        src="/auth/covers/photos.jpg"
        alt=""
      />
      <Panel className="auth-entry">
        <h1>{register ? 'Solicitar una cuenta' : 'Iniciar sesión'}</h1>
        <form className="auth-fields" onSubmit={(event) => void submit(event)}>
          {register && (
            <InputField
              name="name"
              label="Nombre"
              error={fieldErrors.name}
              required
              minLength={2}
              maxLength={80}
              autoComplete="name"
            />
          )}
          <InputField
            name="email"
            label="Correo electrónico"
            error={fieldErrors.email}
            type="email"
            autoComplete="username"
            required
          />
          <InputField
            name="password"
            label="Contraseña"
            error={fieldErrors.password}
            type={show ? 'text' : 'password'}
            required
            maxLength={128}
            minLength={register ? 4 : 1}
            autoComplete={register ? 'new-password' : 'current-password'}
          />
          <label className="auth-check">
            <input
              type="checkbox"
              checked={show}
              onChange={(event) => setShow(event.currentTarget.checked)}
            />{' '}
            Mostrar contraseña
          </label>
          {error && <Feedback error>{error}</Feedback>}
          {notice && <Feedback>{notice}</Feedback>}
          <Button disabled={busy}>
            {register ? 'Enviar solicitud' : 'Entrar'}
          </Button>
        </form>
        <Link to={register ? '/' : '/?view=register'}>
          {register ? 'Volver a iniciar sesión' : 'Solicitar acceso'}
        </Link>
        {!register && (
          <details>
            <summary>¿Olvidaste tu contraseña?</summary>
            <p>
              Pide a la persona administradora que prepare una contraseña
              temporal para tu cuenta.
            </p>
          </details>
        )}
      </Panel>
    </div>
  );
}

function PortalResource({
  icon,
  title,
  description,
  to,
}: {
  icon: IconName;
  title: string;
  description: string;
  to: string;
}) {
  return (
    <Link className="auth-help-card" to={to}>
      <Icon name={icon} />
      <span>
        <strong>{title}</strong>
        <small>{description}</small>
      </span>
      <Icon name="next" />
    </Link>
  );
}

export function App() {
  const [theme, setTheme] = useAppearance();
  const [params] = useSearchParams();
  const [user, setUser] = useState<UserProfile>();
  const [family, setFamily] = useState<FamilyStatus>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [chooser, setChooser] = useState(false);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [person, setPerson] = useState('');
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const account = await api.me(signal);
      if (signal?.aborted) return;
      setUser(account);
      setError('');
      if (!account.passwordTemporary) {
        const status = await api.familyStatus(signal);
        if (signal?.aborted) return;
        api.setFamilyContext(status.contextId);
        setFamily(status);
      }
    } catch (failure) {
      if (signal?.aborted) return;
      if (failure instanceof ApiError && failure.status === 401) {
        setUser(undefined);
        setFamily(undefined);
      } else setError(errorMessage(failure));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);
  useEffect(() => {
    const request = new AbortController();
    function changed(event: StorageEvent) {
      if (event.key === contextEvent) window.location.reload();
    }
    function focus() {
      void load(request.signal);
    }
    function cached(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    void load(request.signal);
    window.addEventListener('storage', changed);
    window.addEventListener('focus', focus);
    window.addEventListener('pageshow', cached);
    return () => {
      request.abort();
      window.removeEventListener('storage', changed);
      window.removeEventListener('focus', focus);
      window.removeEventListener('pageshow', cached);
    };
  }, [load]);
  async function sessionChange(
    work: () => Promise<unknown>,
    destination = '/auth/',
  ) {
    try {
      await work();
      localStorage.setItem(
        contextEvent,
        String(performance.timeOrigin + performance.now()),
      );
      window.location.replace(destination);
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }
  const view = params.get('view');
  const { pathname } = useLocation();
  const showingHelp = pathname === '/help' || pathname.startsWith('/help/');
  const signedIn = !!user && !user.passwordTemporary;
  const control =
    view &&
    ['control', 'accounts', 'storage', 'activity', 'backups'].includes(view)
      ? view
      : undefined;
  const returnApp = applicationIds.find(
    (id) => id === params.get('return') && family?.applications?.includes(id),
  );
  const active = (value: string) =>
    value === (showingHelp ? 'help' : (view ?? 'applications'))
      ? ('page' as const)
      : undefined;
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
          {loading ? (
            <Feedback>Cargando sesión…</Feedback>
          ) : !user ? (
            <AccessForm
              key={view}
              register={view === 'register'}
              complete={() =>
                window.location.replace(
                  showingHelp ? window.location.href : '/auth/',
                )
              }
            />
          ) : user.passwordTemporary ||
            (view === 'profile' && !family?.represented) ? (
            <Panel>
              <h1>
                {user.passwordTemporary
                  ? 'Cambia la contraseña temporal'
                  : 'Mi cuenta'}
              </h1>
              <p>
                {user.name} · {user.email}
              </p>
              {returnApp && (
                <a href={applicationDetails[returnApp].href}>
                  Volver a {applicationDetails[returnApp].label}
                </a>
              )}
              <PasswordChangeForm
                onChange={api.changePassword}
                minimum={user.role === 'ADMIN' ? 12 : 4}
                onSuccess={() => {
                  if (user.passwordTemporary) window.location.replace('/auth/');
                }}
              />
              {!user.passwordTemporary && (
                <section id="sessions">
                  <AccountSessions
                    list={api.listSessions}
                    revokeSession={api.revokeSession}
                  />
                </section>
              )}
            </Panel>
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
            <>
              <div className="auth-row auth-title">
                <div>
                  <p>
                    {new Intl.DateTimeFormat('es', {
                      dateStyle: 'full',
                    }).format(new Date())}
                  </p>
                  <h1>
                    Hola,{' '}
                    {
                      (family?.represented?.name ?? user.name)
                        .trim()
                        .split(/\s+/)[0]
                    }
                  </h1>
                </div>
                {family?.canSwitch && !family.represented && (
                  <div className="auth-row">
                    <Button
                      variant="secondary"
                      onClick={() =>
                        void sessionChange(() =>
                          api.setFamilyMode(!family.admin),
                        )
                      }
                    >
                      {family.admin ? 'Mi perfil' : 'Modo Administrador'}
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setChooser(true);
                        void api
                          .familyModeAccounts('')
                          .then(setPeople, (failure) =>
                            setError(errorMessage(failure)),
                          );
                      }}
                    >
                      Representar
                    </Button>
                  </div>
                )}
              </div>
              <h2>Aplicaciones</h2>
              <div className="auth-apps">
                {family?.applications?.map((application) => {
                  const { label, href, description } =
                    applicationDetails[application];
                  return (
                    <a
                      key={application}
                      href={href}
                      className="auth-application"
                      data-application={application}
                    >
                      <img
                        alt=""
                        src={`${import.meta.env.BASE_URL}covers/${application}.jpg`}
                      />
                      <div className="auth-application-caption">
                        <Icon
                          name={
                            application === 'photos'
                              ? 'photos'
                              : application === 'home'
                                ? 'home'
                                : 'folder'
                          }
                        />
                        <strong>{label}</strong>
                        <span>{description}</span>
                        <span className="auth-application-open">
                          Abrir <Icon name="next" />
                        </span>
                      </div>
                    </a>
                  );
                })}
              </div>
              {family?.applications?.length === 0 && (
                <Feedback>
                  Tu cuenta todavía no tiene aplicaciones asignadas.
                </Feedback>
              )}
              <section
                className="auth-resources"
                aria-labelledby="auth-resources"
              >
                <h2 id="auth-resources">Cuenta y recursos</h2>
                <div>
                  {family?.admin && (
                    <>
                      <PortalResource
                        icon="settings"
                        title="Centro de control"
                        description="Usuarios, roles y permisos"
                        to="/?view=control"
                      />
                      <PortalResource
                        icon="archive"
                        title="Almacenamiento"
                        description="Inventario y conservación"
                        to="/?view=storage"
                      />
                    </>
                  )}
                  {!family?.represented && (
                    <PortalResource
                      icon="person"
                      title="Mi cuenta"
                      description="Perfil, seguridad y sesiones"
                      to="/?view=profile"
                    />
                  )}
                  <PortalResource
                    icon="help"
                    title="Centro de ayuda"
                    description="Guías para las cuatro aplicaciones"
                    to="/help?section=account"
                  />
                </div>
              </section>
            </>
          )}
        </main>
      </div>
      {chooser && (
        <Dialog
          title="Acceder como otra persona"
          onClose={() => setChooser(false)}
        >
          <form
            className="auth-fields"
            onSubmit={(event) => {
              event.preventDefault();
              if (person)
                void sessionChange(() => api.setFamilyMode(false, person));
            }}
          >
            <label>
              Cuenta familiar{' '}
              <select
                value={person}
                onChange={(event) => setPerson(event.currentTarget.value)}
                required
              >
                <option value="">Selecciona una cuenta</option>
                {people.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <Button disabled={!person}>Acceder</Button>
          </form>
        </Dialog>
      )}
    </>
  );
}
