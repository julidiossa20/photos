import { familyRoleSchema, historyLabel } from '@photos/shared';
import { ConfirmDialog } from '@photos/ui/ConfirmDialog';
import { EmptyState } from '@photos/ui/EmptyState';
import { useFormErrors } from '@photos/ui/useFormErrors';
import { type ReactNode, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../../services/api';
import { Button } from '../core/Button';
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

type Accounts = Awaited<ReturnType<typeof api.familyAccounts>>;
type Account = Accounts['accounts'][number];
type Change = (
  action: () => Promise<void>,
  message?: string,
  form?: HTMLFormElement,
) => Promise<void>;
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

/** Asks before leaving unsaved permission changes. */
function useUnsavedGuard(dirty: boolean) {
  const [pending, setPending] = useState<{ message: string; run(): void }>();
  function guard(message: string, run: () => void) {
    if (dirty) setPending({ message, run });
    else run();
  }
  const dialog = pending && (
    <ConfirmDialog
      title="Permisos sin guardar"
      message={pending.message}
      confirmLabel="Salir sin guardar"
      cancelLabel="Seguir editando"
      danger
      onConfirm={pending.run}
      onClose={() => setPending(undefined)}
    />
  );
  return { guard, dialog };
}

import {
  AccountGeneral,
  AccountSecurity,
  RoleOptions,
} from './FamilyAccountDetails';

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
  const { guard, dialog } = useUnsavedGuard(dirty);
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
        onSelect={(id) =>
          guard(
            'Tienes permisos sin guardar. ¿Quieres cambiar de usuario?',
            () =>
              setParams(
                (previous) => {
                  if (id) previous.set('member', id);
                  else previous.delete('member');
                  return previous;
                },
                { replace: true },
              ),
          )
        }
      />
      {filtered.length === 0 && (
        <EmptyState title="No hay usuarios que coincidan." />
      )}
      {selected && (
        <>
          <h3>{selected.name}</h3>
          <Tabs<(typeof accountTabs)[number]>
            items={accountTabs}
            selected={tab}
            onChange={(value) => {
              if (value === tab) return;
              guard(
                'Tienes permisos sin guardar. ¿Quieres cambiar de sección?',
                () => setTab(value),
              );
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
      {dialog}
    </Panel>
  );
}

function UploadSettings({
  data,
  busy,
  change,
}: {
  data: Accounts;
  busy: boolean;
  change: Change;
}) {
  const limits = data.uploadLimits;
  if (!limits) return null;
  return (
    <details>
      <summary>Límites de carga</summary>
      <form
        key={JSON.stringify(limits)}
        className={styles.inline}
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const value = (key: string) =>
            form.get(key) ? Number(form.get(key)) : null;
          void change(
            () =>
              api.setUploadLimits({
                media: value('media'),
                documents: value('documents'),
                folder: value('folder'),
              }),
            'Límites de carga guardados.',
            event.currentTarget,
          );
        }}
      >
        <p>
          En MiB. Deja un campo vacío para usar el límite del servidor. Se
          aplica el menor de ambos.
        </p>
        {(
          [
            ['media', 'Foto o vídeo', 2048],
            ['documents', 'Documento', 512],
            ['folder', 'Carpeta de importación', 16384],
          ] as const
        ).map(([name, label, max]) => (
          <label key={name}>
            {label} (hasta {max} MiB)
            <input
              type="number"
              min={1}
              max={max}
              name={name}
              defaultValue={limits[name] ?? ''}
              placeholder="Servidor"
              disabled={busy}
            />
          </label>
        ))}
        <Button type="submit" disabled={busy}>
          Guardar límites
        </Button>
      </form>
    </details>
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
          checked={data.registrationEnabled}
          disabled={busy}
          onChange={(event) => {
            const enabled = event.currentTarget.checked;
            void change(() => api.setFamilyRegistration(enabled));
          }}
        />{' '}
        Aceptar solicitudes nuevas
      </label>

      {pending.length === 0 && (
        <EmptyState title="No hay solicitudes pendientes." />
      )}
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
                  event.currentTarget,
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

export function FamilyAccounts({
  moderationOnly = false,
}: {
  moderationOnly?: boolean;
}) {
  const [data, setData] = useState<Accounts>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useSearchParams();
  const [dirty, setDirty] = useState(false);
  const { guard, dialog } = useUnsavedGuard(dirty);
  const formErrors = useFormErrors();
  const sectionKeys: readonly string[] = [
    'usuarios',
    'solicitudes',
    'aportaciones',
    'eliminaciones',
    'historial',
  ] as const;
  const tabs: readonly (typeof sections)[number][] = moderationOnly
    ? (['Aportaciones', 'Eliminaciones'] as const)
    : sections;
  const requested = sections[sectionKeys.indexOf(query.get('tarea') ?? '')];
  const section =
    requested && tabs.some((item) => item === requested)
      ? requested
      : moderationOnly
        ? 'Aportaciones'
        : 'Usuarios';
  function setSection(value: (typeof sections)[number]) {
    const key = sectionKeys[sections.indexOf(value)];
    if (key)
      guard('Tienes permisos sin guardar. ¿Quieres salir?', () =>
        setQuery({ tarea: key }),
      );
  }
  async function reload() {
    if (moderationOnly) return;
    setData(await api.familyAccounts());
  }
  useEffect(() => {
    if (moderationOnly) return;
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
  }, [moderationOnly]);
  async function change(
    action: () => Promise<void>,
    message = 'Cambio guardado.',
    form?: HTMLFormElement,
  ) {
    setBusy(true);
    setError('');
    setNotice('');
    formErrors.clear();
    try {
      await action();
      await reload();
      setNotice(message);
    } catch (failure) {
      setError(formErrors.show(form ?? null, failure) ?? errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={styles.management} aria-labelledby="family-management">
      <header>
        <h1 id="family-management">
          {moderationOnly ? 'Revisión familiar' : 'Centro de control'}
        </h1>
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
      {data && !moderationOnly && (
        <UploadSettings data={data} busy={busy} change={change} />
      )}
      {formErrors.summary}
      {error && <Feedback error>{error}</Feedback>}
      {notice && <Feedback>{notice}</Feedback>}
      {!data && !error && !moderationOnly && (
        <Feedback>Cargando administración familiar…</Feedback>
      )}
      {(data || moderationOnly) && (
        <>
          <Tabs<(typeof sections)[number]>
            id="family"
            label="Administración familiar"
            items={tabs}
            selected={section}
            onChange={(value) => setSection(value)}
          />
          <div
            id="family-panel"
            role="tabpanel"
            aria-labelledby={`family-${tabs.indexOf(section)}`}
          >
            {section === 'Usuarios' && data && (
              <AccountsSection
                accounts={data.accounts}
                dirty={dirty}
                onDirty={setDirty}
                busy={busy}
                change={change}
                reload={reload}
              />
            )}
            {section === 'Solicitudes' && data && (
              <Requests data={data} busy={busy} change={change} />
            )}
            {section === 'Aportaciones' && <Moderation reload={reload} />}
            {section === 'Eliminaciones' && (
              <FamilyRemovals onReviewed={reload} />
            )}
            {section === 'Historial' && data && (
              <Panel>
                <h3>Historial administrativo</h3>
                {data.history.length === 0 && (
                  <EmptyState title="Aún no hay acciones registradas." />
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
      {dialog}
    </section>
  );
}
