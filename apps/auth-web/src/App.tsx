import { ApiError, createApi } from '@photos/api-client';
import {
  API_PREFIX,
  type ApplicationAccount,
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
import { Icon } from '@photos/ui/Icon';
import { InputField } from '@photos/ui/InputField';
import { Panel } from '@photos/ui/Panel';
import { PasswordChangeForm } from '@photos/ui/PasswordChangeForm';
import { useAppearance } from '@photos/ui/useAppearance';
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

const HelpPage = lazy(() => import('./help/HelpPage'));

const api = createApi({ baseUrl: API_PREFIX, auth: { kind: 'web' } });
const errorMessage = (cause: unknown) =>
  cause instanceof Error ? cause.message : 'La operación no pudo completarse.';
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
            Pide a la persona administradora que prepare una contraseña temporal
            para tu cuenta.
          </p>
        </details>
      )}
    </Panel>
  );
}

type FamilyAccounts = Awaited<ReturnType<typeof api.familyAccounts>>;
type Managed = FamilyAccounts['accounts'][number];
function Accounts() {
  const [data, setData] = useState<FamilyAccounts>();
  const [entries, setEntries] = useState<ApplicationAccount[]>([]);
  const [reset, setReset] = useState<Managed>();
  const [confirm, setConfirm] = useState<{
    account: Managed;
    action: 'close_sessions' | 'suspend' | 'reject';
    title: string;
  }>();
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    const [accounts, applications] = await Promise.all([
      api.familyAccounts(),
      api.applicationAccounts(),
    ]);
    setData(accounts);
    setEntries(applications);
  }, []);
  useEffect(() => {
    void refresh().catch((failure) => setError(errorMessage(failure)));
  }, [refresh]);
  async function change(work: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await work();
      await refresh();
      return true;
    } catch (failure) {
      setError(errorMessage(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }
  const statusLabels = {
    active: 'Activa',
    pending: 'Pendiente',
    suspended: 'Suspendida',
    rejected: 'Rechazada',
  };
  return (
    <section className="auth-fields">
      <h1>Cuentas y aplicaciones</h1>
      <p>
        Asignar una aplicación abre su entrada. Las carpetas de Photos y
        Documents conservan sus propios permisos.
      </p>
      {error && <Feedback error>{error}</Feedback>}
      <Panel>
        <h2>Solicitudes de registro</h2>
        <label className="auth-check">
          <input
            type="checkbox"
            checked={data?.registrationEnabled ?? false}
            disabled={busy || !data?.registrationAllowed}
            onChange={(event) => {
              const enabled = event.currentTarget.checked;
              void change(() => api.setFamilyRegistration(enabled));
            }}
          />{' '}
          Aceptar solicitudes nuevas
        </label>
      </Panel>
      <InputField
        name="account-search"
        label="Buscar cuentas"
        type="search"
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
      />
      {data?.accounts
        .filter(({ name, email }) =>
          `${name} ${email}`.toLowerCase().includes(query.trim().toLowerCase()),
        )
        .map((account) => {
          const entry = entries.find(({ id }) => id === account.id);
          return (
            <Panel key={account.id}>
              <div className="auth-row">
                <Avatar name={account.name} />
                <div>
                  <h2>{account.name}</h2>
                  <p>
                    {account.email} · {statusLabels[account.state]}
                  </p>
                </div>
              </div>
              {entry && (
                <fieldset className="auth-access">
                  <legend>Acceso a aplicaciones</legend>
                  {applicationIds.map((application) => (
                    <label className="auth-check" key={application}>
                      <input
                        type="checkbox"
                        disabled={busy}
                        checked={entry.applications.includes(application)}
                        onChange={(event) => {
                          const enabled = event.currentTarget.checked;
                          void change(() =>
                            api.setApplicationAccess(
                              account.id,
                              application,
                              enabled,
                            ),
                          );
                        }}
                      />
                      {applicationDetails[application].label}
                    </label>
                  ))}
                  <a href="/library/control">Revisar permisos de carpetas</a>
                </fieldset>
              )}
              {!account.protected && (
                <div className="auth-row">
                  {account.state === 'pending' && (
                    <>
                      <Button
                        disabled={busy}
                        onClick={() =>
                          void change(() =>
                            api.updateFamilyAccount(account.id, {
                              action: 'approve',
                              role: 'reader',
                            }),
                          )
                        }
                      >
                        Aprobar
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() =>
                          setConfirm({
                            account,
                            action: 'reject',
                            title: 'Rechazar solicitud',
                          })
                        }
                      >
                        Rechazar
                      </Button>
                    </>
                  )}
                  {account.state === 'active' && (
                    <>
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() => setReset(account)}
                      >
                        Restablecer contraseña
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() =>
                          setConfirm({
                            account,
                            action: 'close_sessions',
                            title: 'Cerrar sesiones',
                          })
                        }
                      >
                        Cerrar sesiones
                      </Button>
                      <Button
                        variant="danger"
                        disabled={busy}
                        onClick={() =>
                          setConfirm({
                            account,
                            action: 'suspend',
                            title: 'Suspender cuenta',
                          })
                        }
                      >
                        Suspender
                      </Button>
                    </>
                  )}
                  {['suspended', 'rejected'].includes(account.state) && (
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() =>
                        void change(() =>
                          api.updateFamilyAccount(account.id, {
                            action: 'reactivate',
                          }),
                        )
                      }
                    >
                      Reactivar
                    </Button>
                  )}
                </div>
              )}
            </Panel>
          );
        })}
      {data && (
        <Panel>
          <details>
            <summary>Actividad administrativa</summary>
            {data.history.length === 0 ? (
              <p>Todavía no hay actividad.</p>
            ) : (
              <ul className="auth-history">
                {data.history.map((entry) => {
                  const application = applicationIds.find((id) =>
                    entry.action.endsWith(`_${id}`),
                  );
                  const assignment =
                    application &&
                    (entry.action.startsWith('application_granted_') ||
                      entry.action.startsWith('application_revoked_'));
                  const description = assignment
                    ? `Acceso a ${applicationDetails[application].label} ${entry.action.startsWith('application_granted_') ? 'concedido' : 'retirado'}`
                    : entry.action === 'representation_started'
                      ? 'Representación iniciada'
                      : entry.action === 'representation_ended'
                        ? 'Representación finalizada'
                        : 'Acción administrativa';
                  return (
                    <li key={entry.id}>
                      <strong>{description}</strong> · {entry.actor ?? 'Cuenta'}
                      {entry.target ? ` · ${entry.target}` : ''} ·{' '}
                      <time dateTime={entry.createdAt}>
                        {new Date(entry.createdAt).toLocaleString('es')}
                      </time>
                    </li>
                  );
                })}
              </ul>
            )}
          </details>
        </Panel>
      )}
      {confirm && (
        <Dialog
          title={confirm.title}
          onClose={() => {
            if (!busy) setConfirm(undefined);
          }}
        >
          <p>La acción se aplicará a {confirm.account.name}.</p>
          {error && <Feedback error>{error}</Feedback>}
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => {
              void change(() =>
                api.updateFamilyAccount(confirm.account.id, {
                  action: confirm.action,
                }),
              ).then((saved) => {
                if (saved) setConfirm(undefined);
              });
            }}
          >
            Confirmar
          </Button>
        </Dialog>
      )}
      {reset && (
        <Dialog
          title={`Restablecer contraseña de ${reset.name}`}
          onClose={() => setReset(undefined)}
          confirmUnsaved
        >
          <PasswordChangeForm
            managed
            onChange={async ({ currentPassword, newPassword }) => {
              await api.updateFamilyAccount(reset.id, {
                action: 'reset_password',
                currentPassword,
                password: newPassword,
              });
              await refresh();
            }}
            onSuccess={() => setReset(undefined)}
          />
        </Dialog>
      )}
    </section>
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
  async function sessionChange(work: () => Promise<unknown>) {
    try {
      await work();
      localStorage.setItem(
        contextEvent,
        String(performance.timeOrigin + performance.now()),
      );
      window.location.replace('/auth/');
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }
  const view = params.get('view');
  const { pathname } = useLocation();
  const showingHelp = pathname === '/help' || pathname.startsWith('/help/');
  return (
    <>
      <header className="auth-top">
        <Link to="/">
          <Icon name="albums" /> Authentication
        </Link>
        {user && (
          <nav aria-label="Cuenta">
            <Link to="/">Aplicaciones</Link>
            {family?.admin && <Link to="/?view=accounts">Cuentas</Link>}
            <Link to="/help?section=account">Ayuda</Link>
            <details className="auth-account-menu">
              <summary>Mi cuenta</summary>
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
                : 'Tu perfil'}
            </h1>
            <p>
              {user.name} · {user.email}
            </p>
            <PasswordChangeForm
              onChange={api.changePassword}
              minimum={user.role === 'ADMIN' ? 12 : 4}
              onSuccess={() => {
                if (user.passwordTemporary) window.location.replace('/auth/');
              }}
            />
            {!user.passwordTemporary && (
              <AccountSessions
                list={api.listSessions}
                revokeSession={api.revokeSession}
              />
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
        ) : view === 'accounts' && family?.admin ? (
          <Accounts />
        ) : (
          <>
            <div className="auth-row auth-title">
              <div>
                <h1>Aplicaciones</h1>
                <p>
                  {family?.represented
                    ? `Como ${family.represented.name}`
                    : user.name}
                </p>
              </div>
              {family?.canSwitch && (
                <div className="auth-row">
                  <Button
                    variant="secondary"
                    onClick={() =>
                      void sessionChange(() => api.setFamilyMode(!family.admin))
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
            <div className="auth-apps">
              {family?.applications?.map((application) => {
                const { label, href, description } =
                  applicationDetails[application];
                return (
                  <a key={application} href={href} className="auth-application">
                    <Icon
                      name={
                        application === 'photos'
                          ? 'photos'
                          : application === 'home'
                            ? 'calendar'
                            : 'folder'
                      }
                    />
                    <strong>{label}</strong>
                    <span>{description}</span>
                  </a>
                );
              })}
            </div>
            {family?.applications?.length === 0 && (
              <Feedback>
                Tu cuenta todavía no tiene aplicaciones asignadas.
              </Feedback>
            )}
          </>
        )}
      </main>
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
