import { familyRoleSchema, familyRoles } from '@photos/shared';
import { type ReactNode, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../../services/api';
import { Button } from '../core/Button';
import { Dialog } from '../core/Dialog';
import { Feedback } from '../core/Feedback';
import { Icon, type IconName } from '../core/Icon';
import { Panel } from '../core/Panel';
import { Tabs } from '../core/Tabs';
import styles from './FamilyAccounts.module.css';
import { FamilyContributions } from './Library/FamilyContributions';
import { FamilyPermissions } from './Library/FamilyMemberPermissions';
import { FamilyRemovals } from './Library/FamilyRemovals';
import {
  FamilyUserPicker,
  matchesFamilyUser,
} from './Library/FamilyUserPicker';
import { familyRoleLabels } from './Library/familyState';
import { PasswordChangeForm } from './PasswordChangeForm';

type Accounts = Awaited<ReturnType<typeof api.familyAccounts>>;
type Account = Accounts['accounts'][number];
type Change = (action: () => Promise<void>, message?: string) => Promise<void>;
const status = {
  pending: 'Pendiente',
  active: 'Activa',
  suspended: 'Suspendida',
  rejected: 'Rechazada',
};
const historyLabels: Record<string, string> = {
  represented_document_change: 'Cambio en Documentos en representación',
  represented_home_change: 'Cambio en Home en representación',
  application_granted_photos: 'Acceso a Photos concedido',
  application_revoked_photos: 'Acceso a Photos retirado',
  application_granted_documents: 'Acceso a Documents concedido',
  application_revoked_documents: 'Acceso a Documents retirado',
  application_granted_home: 'Acceso a Home concedido',
  application_revoked_home: 'Acceso a Home retirado',
  representation_started: 'Inicio de representación',
  representation_ended: 'Fin de representación',
  approve: 'Cuenta aprobada',
  reject: 'Solicitud rechazada',
  suspend: 'Cuenta suspendida',
  reactivate: 'Cuenta reactivada',
  close_sessions: 'Sesiones cerradas',
  reset_password: 'Contraseña restablecida',
  role_changed: 'Rol familiar guardado',
  access_changed: 'Permisos actualizados',
  membership_revoked: 'Membresía revocada',
  member_invited: 'Invitación enviada',
  registration_opened: 'Registro abierto',
  registration_closed: 'Registro cerrado',
  contribution_approved: 'Aportación aprobada',
  contribution_rejected: 'Aportación rechazada',
};

function historyLabel(action: string) {
  const represented =
    /^represented_write (\S+) \/api\/v1\/(?:family\/)?(media|albums)(.*)$/.exec(
      action,
    );
  if (!represented) return historyLabels[action] ?? 'Acción administrativa';

  const [, method, resource, path] = represented;
  if (resource === 'media') {
    if (path === '/upload') return 'Aportación enviada en representación';
    if (path?.endsWith('/request-removal'))
      return 'Eliminación solicitada en representación';
    if (method === 'PATCH') return 'Favorito actualizado en representación';
  } else {
    if (path === '/') return 'Álbum creado en representación';
    if (path === '/folders') return 'Carpeta creada en representación';
    if (path?.startsWith('/folders/'))
      return 'Carpeta editada en representación';
    if (path === '/organization/move')
      return 'Contenido movido en representación';
    if (path === '/organization/memberships' || path?.endsWith('/items'))
      return 'Contenido de álbum organizado en representación';
    if (method === 'PATCH') return 'Álbum editado en representación';
  }
  return 'Cambio realizado en representación';
}
const date = new Intl.DateTimeFormat('es', {
  dateStyle: 'medium',
  timeStyle: 'short',
});
const sections = [
  'Usuarios',
  'Solicitudes',
  'Aportaciones',
  'Eliminaciones',
  'Historial',
] as const;
const accountTabs = ['General', 'Permisos', 'Seguridad'] as const;

function RoleOptions({
  protectedAccount = false,
}: {
  protectedAccount?: boolean;
}) {
  return familyRoles.map((role) => (
    <option
      key={role}
      value={role}
      disabled={protectedAccount && role !== 'administrator'}
    >
      {familyRoleLabels[role]}
    </option>
  ));
}

function AccountGeneral({
  account,
  busy,
  change,
}: {
  account: Account;
  busy: boolean;
  change: Change;
}) {
  const [role, setRole] = useState(
    account.protected ? 'administrator' : (account.role ?? 'reader'),
  );
  return (
    <>
      <dl className={styles.facts}>
        <div>
          <dt>Nombre</dt>
          <dd>{account.name}</dd>
        </div>
        <div>
          <dt>Correo</dt>
          <dd>{account.email}</dd>
        </div>
        <div>
          <dt>Estado</dt>
          <dd>{status[account.state]}</dd>
        </div>
        <div>
          <dt>Último acceso</dt>
          <dd>
            {account.lastAccess
              ? date.format(new Date(account.lastAccess))
              : 'Sin registrar'}
          </dd>
        </div>
        <div>
          <dt>Rol de instalación</dt>
          <dd>
            {account.installationRole === 'ADMIN'
              ? 'Administrador principal'
              : 'Cuenta de usuario'}
          </dd>
        </div>
        <div>
          <dt>Rol familiar</dt>
          <dd>
            {account.role && account.accepted
              ? familyRoleLabels[account.role]
              : account.role
                ? 'Invitación pendiente'
                : 'Sin rol'}
          </dd>
        </div>
      </dl>
      {account.state === 'active' && (
        <form
          className={styles.inline}
          onSubmit={(event) => {
            event.preventDefault();
            void change(
              () => api.changeFamilyRole(account.id, role),
              'Membresía familiar guardada.',
            );
          }}
        >
          <label>
            Rol familiar
            <select
              value={role}
              onChange={(event) =>
                setRole(familyRoleSchema.parse(event.target.value))
              }
              disabled={
                busy || (account.protected && account.role === 'administrator')
              }
            >
              <RoleOptions protectedAccount={account.protected} />
            </select>
          </label>
          <Button
            type="submit"
            disabled={busy || (account.accepted && account.role === role)}
          >
            {account.accepted ? 'Guardar rol' : 'Asignar rol'}
          </Button>
        </form>
      )}
      {account.protected && (
        <p>
          La administración principal y el último administrador activo tienen
          protección de cuenta.
        </p>
      )}
    </>
  );
}

function AccountSecurity({
  account,
  busy,
  change,
  reload,
}: {
  account: Account;
  busy: boolean;
  change: Change;
  reload(): Promise<void>;
}) {
  const [confirmation, setConfirmation] = useState<{
    label: string;
    action(): Promise<void>;
  }>();
  const [reset, setReset] = useState(false);
  return (
    <div className={styles.security}>
      {account.state === 'active' && (
        <>
          <section>
            <h4>Contraseña</h4>
            {account.installationRole === 'ADMIN' ? (
              <p>
                La contraseña principal se administra desde la configuración de
                instalación.
              </p>
            ) : account.protected ? (
              <p>La cuenta administradora está protegida.</p>
            ) : (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  aria-expanded={reset}
                  onClick={() => setReset(!reset)}
                >
                  Restablecer contraseña
                </Button>
                {reset && (
                  <PasswordChangeForm
                    minimum={account.role === 'administrator' ? 12 : 4}
                    managed
                    onChange={async ({ currentPassword, newPassword }) => {
                      await api.updateFamilyAccount(account.id, {
                        action: 'reset_password',
                        password: newPassword,
                        currentPassword,
                      });
                      await reload();
                    }}
                  />
                )}
              </>
            )}
          </section>
          <section>
            <h4>Sesiones</h4>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() =>
                setConfirmation({
                  label: 'Cerrar sesiones',
                  action: () =>
                    api.updateFamilyAccount(account.id, {
                      action: 'close_sessions',
                    }),
                })
              }
            >
              Cerrar sesiones
            </Button>
          </section>
          <section>
            <h4>Estado de la cuenta</h4>
            {!account.protected && (
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  setConfirmation({
                    label: 'Suspender cuenta',
                    action: () =>
                      api.updateFamilyAccount(account.id, {
                        action: 'suspend',
                      }),
                  })
                }
              >
                Suspender cuenta
              </Button>
            )}
          </section>
        </>
      )}
      {account.state === 'suspended' && (
        <Button
          type="button"
          disabled={busy}
          onClick={() =>
            void change(
              () =>
                api.updateFamilyAccount(account.id, { action: 'reactivate' }),
              'Cuenta reactivada.',
            )
          }
        >
          Reactivar cuenta
        </Button>
      )}
      {confirmation && (
        <Dialog
          title={confirmation.label}
          onClose={() => setConfirmation(undefined)}
        >
          <p>Cuenta seleccionada: {account.name}</p>
          <Button
            type="button"
            disabled={busy}
            onClick={() =>
              void change(async () => {
                await confirmation.action();
                setConfirmation(undefined);
              })
            }
          >
            Confirmar
          </Button>
        </Dialog>
      )}
    </div>
  );
}

function AccountsSection({
  accounts,
  busy,
  change,
  reload,
  dirty,
  onDirty,
}: {
  accounts: Account[];
  dirty: boolean;
  onDirty: (dirty: boolean) => void;
  busy: boolean;
  change: Change;
  reload(): Promise<void>;
}) {
  const [params, setParams] = useSearchParams();
  const [name, setName] = useState('');
  const [tab, setTab] = useState<(typeof accountTabs)[number]>('General');
  const filtered = accounts.filter(
    (entry) => entry.state !== 'pending' && matchesFamilyUser(entry, name),
  );
  const selected = accounts.find(({ id }) => id === params.get('member'));
  let panel: ReactNode;
  if (selected) {
    if (tab === 'General')
      panel = (
        <AccountGeneral
          key={selected.id + selected.role}
          account={selected}
          busy={busy}
          change={change}
        />
      );
    else if (tab === 'Seguridad')
      panel = (
        <AccountSecurity
          key={selected.id}
          account={selected}
          busy={busy}
          change={change}
          reload={reload}
        />
      );
    else if (
      selected.state !== 'active' ||
      !selected.accepted ||
      !selected.role
    )
      panel = (
        <Feedback>
          Activa la cuenta y asigna una membresía familiar en General.
        </Feedback>
      );
    else
      panel = (
        <FamilyPermissions
          key={selected.id}
          member={selected.id}
          onDirty={onDirty}
        />
      );
  }
  return (
    <Panel>
      <h3>Usuarios</h3>
      <FamilyUserPicker
        className={styles.selector}
        accounts={filtered}
        search={name}
        onSearch={setName}
        selected={selected?.id ?? ''}
        onSelect={(id) => {
          if (
            dirty &&
            !window.confirm(
              'Tienes permisos sin guardar. ¿Quieres cambiar de usuario?',
            )
          )
            return;
          setParams(
            (previous) => {
              if (id) previous.set('member', id);
              else previous.delete('member');
              return previous;
            },
            { replace: true },
          );
        }}
      />
      {filtered.length === 0 && <p>No hay usuarios que coincidan.</p>}
      {selected && (
        <>
          <h3>{selected.name}</h3>
          <Tabs<(typeof accountTabs)[number]>
            items={accountTabs}
            selected={tab}
            onChange={(value) => {
              if (
                !dirty ||
                value === tab ||
                window.confirm(
                  'Tienes permisos sin guardar. ¿Quieres cambiar de sección?',
                )
              )
                setTab(value);
            }}
            id="account"
            label="Usuario seleccionado"
          />
          <div
            id="account-panel"
            role="tabpanel"
            aria-labelledby={`account-${accountTabs.indexOf(tab)}`}
          >
            {panel}
          </div>
        </>
      )}
    </Panel>
  );
}

function Requests({
  data,
  busy,
  change,
}: {
  data: Accounts;
  busy: boolean;
  change: Change;
}) {
  const pending = data.accounts.filter(
    (account) => account.state === 'pending',
  );
  return (
    <Panel>
      <h3>Solicitudes pendientes ({pending.length})</h3>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={data.registrationAllowed && data.registrationEnabled}
          disabled={busy || !data.registrationAllowed}
          onChange={(event) => {
            const enabled = event.currentTarget.checked;
            void change(() => api.setFamilyRegistration(enabled));
          }}
        />{' '}
        Permitir solicitudes de registro
      </label>
      {!data.registrationAllowed && (
        <p>La instalación mantiene cerrado el registro.</p>
      )}
      {pending.length === 0 && <p>No hay solicitudes pendientes.</p>}
      <ul className={styles.requests}>
        {pending.map((account) => (
          <li key={account.id}>
            <strong>{account.name}</strong>
            <span>{account.email}</span>
            <form
              className={styles.inline}
              onSubmit={(event) => {
                event.preventDefault();
                const role = familyRoleSchema.parse(
                  new FormData(event.currentTarget).get('role'),
                );
                void change(
                  () =>
                    api.updateFamilyAccount(account.id, {
                      action: 'approve',
                      role,
                    }),
                  'Solicitud aprobada.',
                );
              }}
            >
              <label>
                Rol inicial
                <select name="role" defaultValue="reader">
                  <RoleOptions />
                </select>
              </label>
              <Button type="submit" disabled={busy}>
                Aprobar
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  void change(
                    () =>
                      api.updateFamilyAccount(account.id, { action: 'reject' }),
                    'Solicitud rechazada.',
                  )
                }
              >
                Rechazar
              </Button>
            </form>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Moderation({ reload }: { reload(): Promise<void> }) {
  const [tree, setTree] =
    useState<Awaited<ReturnType<typeof api.familyTree>>>();
  const [error, setError] = useState('');
  useEffect(() => {
    const active = new AbortController();
    void api.familyTree(active.signal).then(
      (value) => {
        if (!active.signal.aborted) setTree(value);
      },
      (failure) => {
        if (!active.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => active.abort();
  }, []);
  if (!tree)
    return error ? (
      <Feedback error>{error}</Feedback>
    ) : (
      <Feedback>Cargando aportaciones…</Feedback>
    );
  function label(name: string, folderId: string | null) {
    const parts = [name];
    let cursor = folderId;
    while (cursor && parts.length < 14) {
      const folder = tree?.folders.find(({ id }) => id === cursor);
      if (!folder) break;
      parts.unshift(folder.name);
      cursor = folder.parentId;
    }
    return parts.join(' / ');
  }
  return (
    <FamilyContributions
      albums={tree.albums
        .filter((album) => !album.smart)
        .map(({ id, name, folderId }) => ({ id, name: label(name, folderId) }))}
      folders={tree.folders.filter(({ parentId }) => parentId === null)}
      onReviewed={reload}
    />
  );
}

function ControlTask({
  icon,
  title,
  count,
  description,
  to,
}: {
  icon: IconName;
  title: string;
  count: number;
  description: string;
  to: string;
}) {
  return (
    <Link className={styles.taskCard} to={to}>
      <span>
        <Icon name={icon} />
        <strong>{count}</strong>
      </span>
      <b>{title}</b>
      <small>{description}</small>
    </Link>
  );
}

export function FamilyAccounts() {
  const [data, setData] = useState<Accounts>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useSearchParams();
  const [dirty, setDirty] = useState(false);
  const sectionKeys: readonly string[] = [
    'usuarios',
    'solicitudes',
    'aportaciones',
    'eliminaciones',
    'historial',
  ] as const;
  const section =
    sections[sectionKeys.indexOf(query.get('tarea') ?? '')] ?? 'Usuarios';
  function setSection(value: (typeof sections)[number]) {
    const key = sectionKeys[sections.indexOf(value)];
    if (
      key &&
      (!dirty || window.confirm('Tienes permisos sin guardar. ¿Quieres salir?'))
    )
      setQuery({ tarea: key });
  }
  async function reload() {
    setData(await api.familyAccounts());
  }
  useEffect(() => {
    const active = new AbortController();
    void api.familyAccounts(active.signal).then(
      (value) => {
        if (!active.signal.aborted) setData(value);
      },
      (failure) => {
        if (!active.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => active.abort();
  }, []);
  async function change(
    action: () => Promise<void>,
    message = 'Cambio guardado.',
  ) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      await reload();
      setNotice(message);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={styles.management} aria-labelledby="family-management">
      <header>
        <h1 id="family-management">Centro de control</h1>
        {data && (
          <>
            <div className={styles.taskCards}>
              <ControlTask
                icon="upload"
                title="Aportaciones pendientes"
                count={data.counts.contributions}
                description="Revisa y publica lo que envió la familia."
                to="?tarea=aportaciones"
              />
              <ControlTask
                icon="trash"
                title="Eliminaciones pendientes"
                count={data.counts.removals}
                description="Revisa las solicitudes sobre recuerdos compartidos."
                to="?tarea=eliminaciones"
              />
              <ControlTask
                icon="plus"
                title="Solicitudes de registro"
                count={
                  data.accounts.filter(({ state }) => state === 'pending')
                    .length
                }
                description="Aprueba a las personas que quieren entrar."
                to="?tarea=solicitudes"
              />
              <ControlTask
                icon="photos"
                title="Fotografías y vídeos sin organizar"
                count={data.counts.unorganized}
                description="Asigna un destino a los recuerdos."
                to="/library?unorganized=1"
              />
            </div>
            <nav
              className={styles.taskLinks}
              aria-label="Administrar la biblioteca"
            >
              <Link to="?tarea=usuarios">Usuarios y permisos</Link>
              <Link to="/library/albums">Carpetas principales</Link>
              <Link to="/library/storage">Almacenamiento</Link>
              <Link to="?tarea=historial">Historial</Link>
            </nav>
          </>
        )}
      </header>
      {error && <Feedback error>{error}</Feedback>}
      {notice && <Feedback>{notice}</Feedback>}
      {!data && !error && (
        <Feedback>Cargando administración familiar…</Feedback>
      )}
      {data && (
        <>
          <Tabs<(typeof sections)[number]>
            id="family"
            label="Administración familiar"
            items={sections}
            selected={section}
            onChange={(value) => setSection(value)}
          />
          <div
            id="family-panel"
            role="tabpanel"
            aria-labelledby={`family-${sections.indexOf(section)}`}
          >
            {section === 'Usuarios' && (
              <AccountsSection
                accounts={data.accounts}
                dirty={dirty}
                onDirty={setDirty}
                busy={busy}
                change={change}
                reload={reload}
              />
            )}
            {section === 'Solicitudes' && (
              <Requests data={data} busy={busy} change={change} />
            )}
            {section === 'Aportaciones' && <Moderation reload={reload} />}
            {section === 'Eliminaciones' && (
              <FamilyRemovals onReviewed={reload} />
            )}
            {section === 'Historial' && (
              <Panel>
                <h3>Historial administrativo</h3>
                {data.history.length === 0 && (
                  <p>Aún no hay acciones registradas.</p>
                )}
                <ul className={styles.requests}>
                  {data.history.map((entry) => (
                    <li key={entry.id}>
                      <time dateTime={entry.createdAt}>
                        {date.format(new Date(entry.createdAt))}
                      </time>
                      <span>
                        {historyLabel(entry.action)} · {entry.actor ?? 'Cuenta'}
                        {entry.target ? ` → ${entry.target}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
          </div>
        </>
      )}
    </section>
  );
}
