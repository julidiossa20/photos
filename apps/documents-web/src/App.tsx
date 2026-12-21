import { ApiError } from '@photos/api-client';
import {
  applicationDetails,
  type FamilyStatus,
  type UserProfile,
} from '@photos/shared';
import { AppSwitcher } from '@photos/ui/AppSwitcher';
import { Button } from '@photos/ui/Button';
import { Feedback } from '@photos/ui/Feedback';
import { Icon } from '@photos/ui/Icon';
import { RepresentationBanner } from '@photos/ui/RepresentationBanner';
import { type FormEvent, useEffect, useState } from 'react';
import { Link, Route, Routes, useNavigate } from 'react-router-dom';
import { api, contextEvent, message } from './api';
import { Library } from './Library';
import { Viewer } from './Viewer';

function useTheme() {
  const [theme, setTheme] = useState(
    () => localStorage.getItem('photos-theme') ?? 'system',
  );
  useEffect(() => {
    const preference = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      document.documentElement.dataset.theme =
        theme === 'system' ? (preference.matches ? 'dark' : 'light') : theme;
    };
    apply();
    localStorage.setItem('photos-theme', theme);
    preference.addEventListener('change', apply);
    return () => preference.removeEventListener('change', apply);
  }, [theme]);
  return [theme, setTheme] as const;
}

function Header({ user, family }: { user: UserProfile; family: FamilyStatus }) {
  const [theme, setTheme] = useTheme();
  const [search, setSearch] = useState('');
  const [choose, setChoose] = useState(false);
  const [accountQuery, setAccountQuery] = useState('');
  const [accounts, setAccounts] = useState<
    Awaited<ReturnType<typeof api.familyModeAccounts>>
  >([]);
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  useEffect(() => {
    if (!choose) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void api
        .familyModeAccounts(accountQuery, controller.signal)
        .then(setAccounts, (error) => {
          if (!controller.signal.aborted) setError(message(error));
        });
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [choose, accountQuery]);
  async function change(admin: boolean, id?: string) {
    setBusy(true);
    try {
      await api.setFamilyMode(admin, id);
      api.suspendFamilyRequests();
      localStorage.setItem(contextEvent, String(Date.now()));
      window.location.replace('/documents/');
    } catch (failure) {
      setError(message(failure));
      setBusy(false);
    }
  }
  async function logout() {
    try {
      await api.logout();
      localStorage.setItem(contextEvent, String(Date.now()));
      window.location.replace('/auth/');
    } catch (failure) {
      setError(message(failure));
    }
  }
  function find(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams();
    if (search.trim()) params.set('q', search.trim());
    navigate(`/?${params}`);
  }
  const active = family.represented?.name ?? user.name;
  return (
    <>
      <header className="documents-topbar">
        <Link className="documents-brand" to="/">
          <Icon name="folder" /> Documents
        </Link>
        <form className="documents-search" onSubmit={find}>
          <label className="visually-hidden" htmlFor="document-search">
            Buscar documentos
          </label>
          <input
            id="document-search"
            type="search"
            placeholder="Buscar por nombre o contenido"
            value={search}
            maxLength={120}
            onChange={(event) => setSearch(event.currentTarget.value)}
          />
          <Button type="submit" variant="subtle" aria-label="Buscar">
            <Icon name="search" />
          </Button>
        </form>
        <div className="documents-account">
          <AppSwitcher
            current="documents"
            destinations={(family.applications ?? ['documents']).map((id) => ({
              id,
              ...applicationDetails[id],
            }))}
          />
          {family.canSwitch && (
            <select
              aria-label="Modo de acceso"
              disabled={busy}
              value={
                family.represented
                  ? 'represented'
                  : family.admin
                    ? 'admin'
                    : 'profile'
              }
              onChange={(event) => {
                if (event.currentTarget.value === 'choose') setChoose(true);
                else void change(event.currentTarget.value === 'admin');
              }}
            >
              <option value="profile">Mi perfil</option>
              <option value="admin">Administrador</option>
              {family.represented && (
                <option value="represented">Cuenta familiar</option>
              )}
              <option value="choose">Acceder como otra persona…</option>
            </select>
          )}
          <details className="documents-account-menu">
            <summary aria-label="Opciones de cuenta" title={active}>
              {active.slice(0, 2).toUpperCase()}
            </summary>
            <div className="documents-flyout">
              <strong>{active}</strong>
              <a href="/auth/?view=profile&return=documents">Perfil</a>
              {family.admin && (
                <>
                  <a href="/auth/?view=accounts">Cuentas y aplicaciones</a>
                  <a href="/auth/?view=accounts">Permisos de carpetas</a>
                </>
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
              <Button variant="secondary" onClick={() => void logout()}>
                Cerrar sesión
              </Button>
            </div>
          </details>
        </div>
      </header>
      {family.represented && (
        <RepresentationBanner name={active} leave={() => void change(false)} />
      )}
      {error && <Feedback error>{error}</Feedback>}
      {choose && (
        <form
          className="documents-identity-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (target) void change(false, target);
          }}
        >
          <label>
            Buscar por nombre o correo{' '}
            <input
              type="search"
              value={accountQuery}
              onChange={(event) => {
                setTarget('');
                setAccountQuery(event.currentTarget.value);
              }}
            />
          </label>
          <label>
            Cuenta familiar{' '}
            <select
              value={target}
              onChange={(event) => setTarget(event.currentTarget.value)}
            >
              <option value="">Selecciona un usuario</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} · {account.email}
                </option>
              ))}
            </select>
          </label>
          <Button disabled={!target || busy}>Acceder</Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setChoose(false)}
          >
            Cancelar
          </Button>
        </form>
      )}
    </>
  );
}

type Session = { user: UserProfile; family: FamilyStatus };
export default function App() {
  const [session, setSession] = useState<Session>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    let active = controller;
    let current: Session | undefined;
    function reload() {
      api.suspendFamilyRequests();
      active.abort();
      setSession(undefined);
      window.location.reload();
    }
    async function read() {
      active.abort();
      active = new AbortController();
      const { signal } = active;
      try {
        const user = await api.me(signal);
        if (user.passwordTemporary) {
          window.location.replace('/auth/?view=profile');
          return;
        }
        const family = await api.familyStatus(signal);
        if (signal.aborted) return;
        if (current && current.family.contextId !== family.contextId) {
          reload();
          return;
        }
        if (
          current?.family.epoch === family.epoch &&
          current?.family.admin === family.admin &&
          current?.user.id === user.id
        )
          return;
        api.setFamilyContext(family.contextId);
        current = { user, family };
        setSession(current);
        setError('');
      } catch (failure) {
        if (signal.aborted) return;
        if (failure instanceof ApiError && failure.status === 401) {
          window.location.replace('/auth/');
          return;
        }
        current = undefined;
        setSession(undefined);
        setError(message(failure));
      }
    }
    function storage(event: StorageEvent) {
      if (event.key === contextEvent) reload();
    }
    function pageHide(event: PageTransitionEvent) {
      if (event.persisted) document.body.hidden = true;
    }
    function pageShow(event: PageTransitionEvent) {
      if (event.persisted) reload();
    }
    void read();
    const interval = window.setInterval(() => void read(), 15_000);
    window.addEventListener('focus', read);
    window.addEventListener('storage', storage);
    window.addEventListener('pagehide', pageHide);
    window.addEventListener('pageshow', pageShow);
    return () => {
      active.abort();
      window.clearInterval(interval);
      window.removeEventListener('focus', read);
      window.removeEventListener('storage', storage);
      window.removeEventListener('pagehide', pageHide);
      window.removeEventListener('pageshow', pageShow);
    };
  }, []);
  if (!session)
    return (
      <main className="documents-loading">
        {error ? (
          <Feedback error>{error}</Feedback>
        ) : (
          <Feedback>Abriendo Documents…</Feedback>
        )}
      </main>
    );
  const { user, family } = session;
  if (!family.applications?.includes('documents'))
    return (
      <main className="documents-loading">
        <Feedback>Tu cuenta no tiene acceso a Documents.</Feedback>
        <a href="/auth/">Ver tus aplicaciones</a>
      </main>
    );
  return (
    <div key={`${family.contextId}:${family.epoch}`}>
      <a className="skip-documents" href="#documents-main">
        Saltar al contenido
      </a>
      <Header user={user} family={family} />
      <Routes>
        <Route
          index
          element={<Library admin={family.admin} context={family.contextId} />}
        />
        <Route path="view/:id" element={<Viewer admin={family.admin} />} />
        <Route
          path="*"
          element={
            <main className="documents-loading">
              <Feedback>No encontramos esa página.</Feedback>
              <Link to="/">Volver a Documentos</Link>
            </main>
          }
        />
      </Routes>
    </div>
  );
}
