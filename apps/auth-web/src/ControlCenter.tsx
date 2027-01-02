import {
  applicationDetails,
  applicationIds,
  type FamilyPermissionPage,
  familyRoleSchema,
  historyLabel,
} from '@photos/shared';
import { Avatar } from '@photos/ui/Avatar';
import { Button, ButtonLink } from '@photos/ui/Button';
import { ConfirmDialog } from '@photos/ui/ConfirmDialog';
import { Dialog } from '@photos/ui/Dialog';
import { FamilyPermissions } from '@photos/ui/FamilyPermissions';
import { Feedback } from '@photos/ui/Feedback';
import { Icon } from '@photos/ui/Icon';
import { PageHeading } from '@photos/ui/PageHeading';
import { Panel } from '@photos/ui/Panel';
import { PasswordChangeForm } from '@photos/ui/PasswordChangeForm';
import { SearchField } from '@photos/ui/SearchField';
import { SelectField } from '@photos/ui/SelectField';
import { StorageOverviewPanel } from '@photos/ui/StorageOverview';
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from './client';
import { AndroidReleaseAdmin } from './components/pages/device/AndroidReleaseAdmin';

type Directory = Awaited<ReturnType<typeof api.familyAccounts>>;
type Person = Directory['accounts'][number];
type Access = Awaited<ReturnType<typeof api.applicationAccounts>>;
const status = {
  active: 'Activa',
  pending: 'Pendiente',
  suspended: 'Suspendida',
  rejected: 'Rechazada',
};
const role = { administrator: 'Administrador', reader: 'Cuenta familiar' };

function Activity({ entries }: { entries: Directory['history'] }) {
  if (!entries.length) return <p>Todavía no hay actividad en esta vista.</p>;
  return (
    <ol className="auth-history">
      {entries.map((entry) => (
        <li key={entry.id}>
          <strong>{historyLabel(entry.action)}</strong>
          <span>
            {entry.actor ?? 'Cuenta'}
            {entry.target ? ` · ${entry.target}` : ''}
          </span>
          <time dateTime={entry.createdAt}>
            {new Date(entry.createdAt).toLocaleString('es')}
          </time>
        </li>
      ))}
    </ol>
  );
}

function BackupCenter() {
  return (
    <section className="auth-fields">
      <PageHeading
        title="Respaldos y recuperación"
        description="Consulta qué conserva cada copia y cómo verificarla antes de usarla."
      />
      <Panel>
        <h2>Copia de toda la instalación</h2>
        <p>
          La copia coordinada guarda PostgreSQL y el volumen multimedia.
          Recupera las cuentas y permisos junto con los datos de Photos,
          Documents y Home.
        </p>
        <ButtonLink
          variant="secondary"
          to="/help/storage#inventario-exportación-y-respaldos"
        >
          Consultar el procedimiento
        </ButtonLink>
      </Panel>
      <Panel>
        <h2>Exportación portable familiar</h2>
        <p>
          Reúne los originales y el catálogo familiar, incluidos los documentos
          y los datos de Home. Para recuperar las cuentas de inicio de sesión
          usa la copia coordinada.
        </p>
      </Panel>
      <Panel>
        <h2>Antes de restaurar</h2>
        <p>
          Verifica la copia y ensaya la recuperación en un destino vacío y
          aislado. La persona responsable de la instalación realiza estas
          operaciones desde la consola.
        </p>
      </Panel>
    </section>
  );
}

export function ControlCenter({
  view,
  currentUser,
  represent,
}: {
  view: string;
  currentUser: string;
  represent(id: string): Promise<void>;
}) {
  const [params] = useSearchParams();
  const [directory, setDirectory] = useState<Directory>();
  const [access, setAccess] = useState<Access>([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [permission, setPermission] = useState<'photos' | 'documents'>();
  const [permissionDirty, setPermissionDirty] = useState(false);
  const [folders, setFolders] = useState<FamilyPermissionPage>();
  const [folderError, setFolderError] = useState('');
  const [reset, setReset] = useState<Person>();
  const [confirmation, setConfirmation] = useState<{
    person: Person;
    label: string;
    action: 'suspend' | 'close_sessions' | 'reject';
  }>();
  const needsDirectory = ['control', 'accounts', 'activity'].includes(view);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    const [data, grants] = await Promise.all([
      api.familyAccounts(signal),
      api.applicationAccounts(signal),
    ]);
    if (!signal?.aborted) {
      setDirectory(data);
      setAccess(grants);
      setError('');
    }
  }, []);
  useEffect(() => {
    if (!needsDirectory) return;
    const request = new AbortController();
    void refresh(request.signal).catch((failure) => {
      if (!request.signal.aborted) setError(errorMessage(failure));
    });
    return () => request.abort();
  }, [needsDirectory, refresh]);
  const selected = directory?.accounts.find(
    ({ id }) => id === (params.get('person') ?? params.get('member')),
  );
  const permissionMember = selected?.accepted ? selected.id : undefined;
  useEffect(() => {
    setFolders(undefined);
    setFolderError('');
    if (!permissionMember || permission) return;
    const request = new AbortController();
    void api.familyMemberPermissions(permissionMember, request.signal).then(
      (value) => {
        if (!request.signal.aborted) setFolders(value);
      },
      (failure) => {
        if (!request.signal.aborted) setFolderError(errorMessage(failure));
      },
    );
    return () => request.abort();
  }, [permissionMember, permission]);

  async function change(work: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await work();
      await refresh();
    } catch (failure) {
      setError(errorMessage(failure));
      throw failure;
    } finally {
      setBusy(false);
    }
  }
  const save = (work: () => Promise<unknown>) => {
    void change(work).catch(() => undefined);
  };
  if (view === 'storage')
    return (
      <>
        <StorageOverviewPanel api={api} portal />
        <AndroidReleaseAdmin client={api} />
      </>
    );
  if (view === 'backups') return <BackupCenter />;
  if (error && !directory)
    return (
      <Feedback error>
        {error}{' '}
        <Button
          variant="subtle"
          onClick={() =>
            void refresh().catch((failure) => setError(errorMessage(failure)))
          }
        >
          Reintentar
        </Button>
      </Feedback>
    );
  if (!directory) return <Feedback>Cargando el Centro de control…</Feedback>;
  if (view === 'activity')
    return (
      <section className="auth-fields">
        <PageHeading title="Actividad administrativa" />
        <Panel>
          <Activity entries={directory.history} />
        </Panel>
      </section>
    );
  if (view === 'control')
    return (
      <section className="auth-fields">
        <PageHeading
          title="Centro de control"
          description="Gestiona las cuentas, los permisos y el espacio compartido de la familia."
        />
        <div className="auth-control-grid">
          <Link className="auth-control-tile" to="/?view=accounts">
            <Icon name="albums" />
            <strong>
              {
                directory.accounts.filter(({ state }) => state === 'active')
                  .length
              }
            </strong>
            <span>Cuentas activas</span>
          </Link>
          <Link
            className="auth-control-tile"
            to="/?view=accounts&filter=pending"
          >
            <Icon name="clock" />
            <strong>
              {
                directory.accounts.filter(({ state }) => state === 'pending')
                  .length
              }
            </strong>
            <span>Solicitudes de registro</span>
          </Link>
          <Link className="auth-control-tile" to="/?view=storage">
            <Icon name="folder" />
            <strong>Almacenamiento</strong>
            <span>Espacio e integridad</span>
          </Link>
          <Link className="auth-control-tile" to="/?view=backups">
            <Icon name="archive" />
            <strong>Respaldos</strong>
            <span>Exportación y recuperación</span>
          </Link>
        </div>
        <Panel>
          <h2>Pendientes en Photos</h2>
          <p>
            {directory.counts.contributions} aportaciones y{' '}
            {directory.counts.removals} solicitudes de retirada pendientes.
          </p>
          <ButtonLink
            variant="secondary"
            to="/library/moderation"
            reloadDocument
          >
            Revisar en Photos
          </ButtonLink>
        </Panel>
        <ButtonLink variant="subtle" to="/?view=activity">
          Consultar actividad administrativa
        </ButtonLink>
      </section>
    );
  const grants = access.find(({ id }) => id === selected?.id);
  const waiting = params.get('filter') === 'pending';
  return (
    <section className="auth-fields">
      <PageHeading
        title="Cuentas y aplicaciones"
        description="Elige una persona para consultar o cambiar sus accesos."
      />
      {error && <Feedback error>{error}</Feedback>}
      {!selected ? (
        <>
          <Panel>
            <label className="auth-check">
              <input
                type="checkbox"
                checked={directory.registrationEnabled}
                disabled={busy}
                onChange={(event) => {
                  const enabled = event.currentTarget.checked;
                  save(() => api.setFamilyRegistration(enabled));
                }}
              />
              Aceptar solicitudes nuevas
            </label>
          </Panel>
          <SearchField
            name="account-search"
            label="Buscar cuentas"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
          {waiting && <Link to="/?view=accounts">Ver todas las cuentas</Link>}
          <ul className="auth-people">
            {directory.accounts
              .filter(
                (person) =>
                  (!waiting || person.state === 'pending') &&
                  `${person.name} ${person.email}`
                    .toLocaleLowerCase()
                    .includes(query.trim().toLocaleLowerCase()),
              )
              .map((person) => (
                <li key={person.id}>
                  <Link to={`/?view=accounts&person=${person.id}`}>
                    <Avatar name={person.name} />
                    <span>
                      <strong>{person.name}</strong>
                      <small>{person.email}</small>
                    </span>
                    <span className="auth-status" data-state={person.state}>
                      {status[person.state]}
                    </span>
                    <Icon name="next" />
                  </Link>
                </li>
              ))}
          </ul>
        </>
      ) : (
        <>
          <Link to="/?view=accounts">Volver a cuentas</Link>
          <Panel>
            <div className="auth-person-heading">
              <Avatar name={selected.name} />
              <div>
                <h2>{selected.name}</h2>
                <p>{selected.email}</p>
                <span className="auth-status" data-state={selected.state}>
                  {status[selected.state]}
                </span>
              </div>
              {selected.id !== currentUser &&
                selected.state === 'active' &&
                selected.accepted && (
                  <Button
                    variant="secondary"
                    onClick={() => void represent(selected.id)}
                  >
                    Representar
                  </Button>
                )}
            </div>
            {selected.state === 'active' && selected.accepted && (
              <SelectField
                label="Rol familiar"
                value={selected.role ?? 'reader'}
                disabled={busy || selected.protected}
                onChange={(event) => {
                  const choice = familyRoleSchema.parse(
                    event.currentTarget.value,
                  );
                  save(() => api.changeFamilyRole(selected.id, choice));
                }}
              >
                {Object.entries(role).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </SelectField>
            )}
          </Panel>
          <Panel>
            <h2>Acceso a aplicaciones</h2>
            {selected.role === 'administrator' && (
              <p>
                Estas asignaciones se aplican en Mi perfil. Con el Modo
                Administrador activo están disponibles todas las aplicaciones.
              </p>
            )}
            <div className="auth-app-permissions">
              {applicationIds.map((id) => {
                const app = applicationDetails[id];
                const enabled = grants?.applications.includes(id) ?? false;
                return (
                  <section key={id} className="auth-app-permission">
                    <label className="auth-check">
                      <input
                        type="checkbox"
                        checked={enabled}
                        disabled={busy || !grants}
                        onChange={(event) => {
                          const next = event.currentTarget.checked;
                          save(() =>
                            api.setApplicationAccess(selected.id, id, next),
                          );
                        }}
                      />
                      <strong>{app.label}</strong>
                      <span
                        className="auth-status"
                        data-state={enabled ? 'active' : undefined}
                      >
                        {enabled ? 'Permitido' : 'Sin acceso'}
                      </span>
                    </label>
                    <p>{app.description}</p>
                    {id !== 'home' && selected.accepted && (
                      <div className="auth-assigned">
                        <h4>Carpetas asignadas</h4>
                        {folderError && <p>{folderError}</p>}
                        {folders && (
                          <ul>
                            {folders.folders
                              .filter(
                                (folder) =>
                                  (folder.application ?? 'photos') === id &&
                                  folder.level,
                              )
                              .map((folder) => (
                                <li key={folder.id}>
                                  <Icon name="folder" />
                                  <span>{folder.name}</span>
                                  <small>
                                    {folder.level === 'organize'
                                      ? 'Organizar'
                                      : 'Consultar'}
                                  </small>
                                </li>
                              ))}
                          </ul>
                        )}
                        {folders &&
                          !folders.folders.some(
                            (folder) =>
                              (folder.application ?? 'photos') === id &&
                              folder.level,
                          ) && (
                            <p>
                              {folders.nextOffset
                                ? 'Consulta el listado completo para ver más carpetas.'
                                : 'Sin asignaciones directas.'}
                            </p>
                          )}
                      </div>
                    )}
                    {id !== 'home' && selected.accepted && (
                      <Button
                        variant="subtle"
                        onClick={() => setPermission(id)}
                      >
                        <Icon name="folder" /> Administrar carpetas de{' '}
                        {app.label}
                      </Button>
                    )}
                  </section>
                );
              })}
            </div>
            <p>
              Los permisos de una carpeta se heredan en las subcarpetas. El
              acceso a cada aplicación se concede por separado.
            </p>
          </Panel>
          <Panel>
            <h2>Seguridad y sesiones</h2>
            {selected.lastAccess && (
              <p>
                Último acceso el{' '}
                {new Date(selected.lastAccess).toLocaleString('es')}.
              </p>
            )}
            {!selected.protected && (
              <div className="auth-row">
                {selected.state === 'pending' && (
                  <form
                    className="auth-row"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const choice = familyRoleSchema.parse(
                        new FormData(event.currentTarget).get('role'),
                      );
                      save(() =>
                        api.updateFamilyAccount(selected.id, {
                          action: 'approve',
                          role: choice,
                        }),
                      );
                    }}
                  >
                    <SelectField
                      name="role"
                      label="Rol inicial"
                      defaultValue="reader"
                    >
                      <option value="reader">Cuenta familiar</option>
                      <option value="administrator">Administrador</option>
                    </SelectField>
                    <Button type="submit" disabled={busy}>
                      Aprobar
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() =>
                        setConfirmation({
                          person: selected,
                          label: 'Rechazar solicitud',
                          action: 'reject',
                        })
                      }
                    >
                      Rechazar
                    </Button>
                  </form>
                )}
                {selected.state === 'active' && (
                  <>
                    <Button
                      variant="secondary"
                      onClick={() => setReset(selected)}
                    >
                      Restablecer contraseña
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() =>
                        setConfirmation({
                          person: selected,
                          label: 'Cerrar sesiones',
                          action: 'close_sessions',
                        })
                      }
                    >
                      Cerrar sesiones
                    </Button>
                    <Button
                      variant="danger"
                      onClick={() =>
                        setConfirmation({
                          person: selected,
                          label: 'Suspender cuenta',
                          action: 'suspend',
                        })
                      }
                    >
                      Suspender
                    </Button>
                  </>
                )}
                {['suspended', 'rejected'].includes(selected.state) && (
                  <Button
                    disabled={busy}
                    onClick={() =>
                      save(() =>
                        api.updateFamilyAccount(selected.id, {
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
          <Panel>
            <h2>Actividad de la cuenta</h2>
            <Activity
              entries={directory.history.filter(
                ({ targetId }) => targetId === selected.id,
              )}
            />
          </Panel>
          {permission && (
            <Dialog
              title={`Carpetas de ${applicationDetails[permission].label}`}
              onClose={() => {
                if (
                  !permissionDirty ||
                  window.confirm(
                    'Hay permisos sin guardar. ¿Quieres cerrar el formulario?',
                  )
                ) {
                  setPermission(undefined);
                  setPermissionDirty(false);
                }
              }}
            >
              <FamilyPermissions
                key={permission + selected.id}
                api={api}
                member={selected.id}
                application={permission}
                onDirty={setPermissionDirty}
                portal
              />
            </Dialog>
          )}
        </>
      )}
      {confirmation && (
        <ConfirmDialog
          title={confirmation.label}
          message={`La acción se aplicará a ${confirmation.person.name}.`}
          danger
          onClose={() => setConfirmation(undefined)}
          onConfirm={() =>
            change(() =>
              api.updateFamilyAccount(confirmation.person.id, {
                action: confirmation.action,
              }),
            )
          }
        />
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
