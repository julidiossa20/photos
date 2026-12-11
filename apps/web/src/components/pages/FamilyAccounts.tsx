import { familyRoleSchema, familyRoles } from '@photos/shared';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../services/api';
import { Button } from '../core/Button';
import { Dialog } from '../core/Dialog';
import { Feedback } from '../core/Feedback';
import { Panel } from '../core/Panel';
import { FamilyAccessControl } from './Library/FamilyAccessControl';
import { FamilyContributions } from './Library/FamilyContributions';
import { familyRoleLabels } from './Library/familyState';
import { PasswordChangeForm } from './PasswordChangeForm';
import styles from './ProfilePage.module.css';

type Accounts = Awaited<ReturnType<typeof api.familyAccounts>>;
type Tree = Awaited<ReturnType<typeof api.familyTree>>;
type Resource = { kind: 'folders' | 'albums'; id: string };
const statuses = {
  pending: 'Pendiente',
  active: 'Activa',
  suspended: 'Suspendida',
  rejected: 'Rechazada',
};
const actions: Record<string, string> = {
  approve: 'Cuenta aprobada',
  reject: 'Solicitud rechazada',
  suspend: 'Cuenta suspendida',
  reactivate: 'Cuenta reactivada',
  close_sessions: 'Sesiones cerradas',
  reset_password: 'Contraseña restablecida',
  role_changed: 'Rol cambiado',
  access_changed: 'Permisos actualizados',
  membership_revoked: 'Acceso revocado',
  member_invited: 'Invitación enviada',
  registration_opened: 'Registro abierto',
  registration_closed: 'Registro cerrado',
  contribution_approved: 'Aportación aprobada',
  contribution_rejected: 'Aportación rechazada',
};
const date = new Intl.DateTimeFormat('es', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

function AccessTree({ tree }: { tree: Tree }) {
  const [selected, select] = useState<Resource>();
  function branch(parent: string | null) {
    return (
      <ul>
        {tree.folders
          .filter((folder) => folder.parentId === parent)
          .map((folder) => (
            <li key={folder.id}>
              <Button
                variant="subtle"
                aria-pressed={selected?.id === folder.id}
                onClick={() => select({ kind: 'folders', id: folder.id })}
              >
                {folder.name}
              </Button>
              {branch(folder.id)}
            </li>
          ))}
        {tree.albums
          .filter((album) => album.folderId === parent)
          .map((album) => (
            <li key={album.id}>
              <Button
                variant="subtle"
                aria-pressed={selected?.id === album.id}
                onClick={() => select({ kind: 'albums', id: album.id })}
              >
                {album.name}
                {album.smart ? ' (inteligente)' : ''}
              </Button>
            </li>
          ))}
      </ul>
    );
  }
  return (
    <Panel>
      <h2>Permisos de carpetas y álbumes</h2>
      <p>
        Selecciona una carpeta o álbum para asignar el acceso de cada miembro.
        Desde el visor puedes ajustar el acceso de una fotografía.
      </p>
      {tree.folders.length || tree.albums.length ? (
        branch(null)
      ) : (
        <p>Aún no hay carpetas ni álbumes familiares.</p>
      )}
      {selected && (
        <FamilyAccessControl kind={selected.kind} id={selected.id} management />
      )}
    </Panel>
  );
}

export function FamilyAccounts() {
  const [data, setData] = useState<Accounts>();
  const [tree, setTree] = useState<Tree>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reset, setReset] = useState('');
  const [revoke, setRevoke] = useState<{ id: string; name: string }>();
  useEffect(() => {
    const active = new AbortController();
    void Promise.all([
      api.familyAccounts(active.signal),
      api.familyTree(active.signal),
    ]).then(
      ([accounts, folders]) => {
        if (!active.signal.aborted) {
          setData(accounts);
          setTree(folders);
        }
      },
      (failure) => {
        if (!active.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => active.abort();
  }, []);
  async function save(change: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await change();
      setData(await api.familyAccounts());
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Panel>
        <h2>Cuentas familiares</h2>
        {error && <Feedback error>{error}</Feedback>}
        {!data && !error && <Feedback>Cargando cuentas…</Feedback>}
        {data && (
          <>
            <p role="status">
              Solicitudes pendientes:{' '}
              {
                data.accounts.filter((account) => account.state === 'pending')
                  .length
              }
            </p>
            <label>
              <input
                type="checkbox"
                checked={data.registrationAllowed && data.registrationEnabled}
                disabled={busy || !data.registrationAllowed}
                onChange={(event) => {
                  const enabled = event.currentTarget.checked;
                  void save(() => api.setFamilyRegistration(enabled));
                }}
              />{' '}
              Permitir solicitudes de registro
            </label>
            {!data.registrationAllowed && (
              <p>El entorno mantiene cerrado el registro.</p>
            )}
            <details>
              <summary>Invitar a una cuenta existente</summary>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = event.currentTarget;
                  const fields = new FormData(form);
                  const role = familyRoleSchema.parse(fields.get('role'));
                  void save(async () => {
                    await api.inviteFamilyMember(
                      String(fields.get('email')),
                      role,
                    );
                    form.reset();
                  });
                }}
              >
                <label>
                  Correo <input name="email" type="email" required />
                </label>
                <label>
                  Rol de la invitación{' '}
                  <select name="role" defaultValue="reader">
                    {familyRoles.map((role) => (
                      <option key={role} value={role}>
                        {familyRoleLabels[role]}
                      </option>
                    ))}
                  </select>
                </label>
                <Button type="submit" disabled={busy}>
                  Invitar
                </Button>
              </form>
            </details>
            {data.accounts.map((account) => (
              <details key={account.id}>
                <summary>
                  {account.name} · {statuses[account.state]}
                  {account.role ? ' · ' + familyRoleLabels[account.role] : ''}
                  {account.role && !account.accepted
                    ? ' · Invitación pendiente'
                    : ''}
                </summary>
                <p>
                  {account.email} · Último acceso{' '}
                  {account.lastAccess
                    ? date.format(new Date(account.lastAccess))
                    : 'sin registrar'}
                </p>
                {account.state === 'pending' && (
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      const role = familyRoleSchema.parse(
                        new FormData(event.currentTarget).get('role'),
                      );
                      void save(() =>
                        api.updateFamilyAccount(account.id, {
                          action: 'approve',
                          role,
                        }),
                      );
                    }}
                  >
                    <label>
                      Rol inicial de {account.name}{' '}
                      <select name="role" defaultValue="reader" disabled={busy}>
                        {familyRoles.map((role) => (
                          <option key={role} value={role}>
                            {familyRoleLabels[role]}
                          </option>
                        ))}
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
                        void save(() =>
                          api.updateFamilyAccount(account.id, {
                            action: 'reject',
                          }),
                        )
                      }
                    >
                      Rechazar
                    </Button>
                  </form>
                )}
                {account.state === 'active' && (
                  <>
                    {account.role && (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => setRevoke(account)}
                      >
                        Revocar acceso familiar
                      </Button>
                    )}
                    {account.role && (
                      <label>
                        Rol familiar de {account.name}{' '}
                        <select
                          value={account.role}
                          disabled={busy}
                          onChange={(event) => {
                            const role = familyRoleSchema.parse(
                              event.currentTarget.value,
                            );
                            void save(() =>
                              api.changeFamilyRole(account.id, role),
                            );
                          }}
                        >
                          {familyRoles.map((role) => (
                            <option key={role} value={role}>
                              {familyRoleLabels[role]}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy}
                      onClick={() =>
                        void save(() =>
                          api.updateFamilyAccount(account.id, {
                            action: 'suspend',
                          }),
                        )
                      }
                    >
                      Suspender
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy}
                      onClick={() =>
                        void save(() =>
                          api.updateFamilyAccount(account.id, {
                            action: 'close_sessions',
                          }),
                        )
                      }
                    >
                      Cerrar sesiones
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy}
                      onClick={() =>
                        setReset(reset === account.id ? '' : account.id)
                      }
                    >
                      Restablecer contraseña
                    </Button>
                    {reset === account.id && (
                      <PasswordChangeForm
                        managed
                        onChange={({ currentPassword, newPassword }) =>
                          api.updateFamilyAccount(account.id, {
                            action: 'reset_password',
                            password: newPassword,
                            currentPassword,
                          })
                        }
                        onSuccess={() =>
                          void api
                            .familyAccounts()
                            .then(setData, (failure) =>
                              setError(errorMessage(failure)),
                            )
                        }
                      />
                    )}
                  </>
                )}
                {account.state === 'suspended' && (
                  <Button
                    disabled={busy}
                    onClick={() =>
                      void save(() =>
                        api.updateFamilyAccount(account.id, {
                          action: 'reactivate',
                        }),
                      )
                    }
                  >
                    Reactivar
                  </Button>
                )}
              </details>
            ))}
            <details className={styles.accountRecovery}>
              <summary>Historial de administración</summary>
              <ul>
                {data.history.map((entry) => (
                  <li key={entry.id}>
                    {date.format(new Date(entry.createdAt))} ·{' '}
                    {actions[entry.action] ?? entry.action} ·{' '}
                    {entry.actor ?? 'Cuenta'}
                    {entry.target ? ' → ' + entry.target : ''}
                  </li>
                ))}
              </ul>
            </details>
          </>
        )}
      </Panel>
      {revoke && (
        <Dialog
          title="Revocar acceso familiar"
          onClose={() => setRevoke(undefined)}
        >
          <p>¿Revocar el acceso familiar de {revoke.name}?</p>
          <Button
            type="button"
            disabled={busy}
            onClick={() =>
              void save(async () => {
                await api.revokeFamilyMember(revoke.id);
                setRevoke(undefined);
              })
            }
          >
            Confirmar revocación
          </Button>
        </Dialog>
      )}
      {tree && <AccessTree tree={tree} />}
      {tree && data && (
        <FamilyContributions
          albums={tree.albums.filter((album) => !album.smart)}
          members={data.accounts.filter(
            (account) =>
              account.state === 'active' &&
              account.accepted &&
              account.role !== 'administrator',
          )}
        />
      )}
    </>
  );
}
