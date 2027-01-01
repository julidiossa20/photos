import { familyRoleSchema, familyRoles } from '@photos/shared';
import { useState } from 'react';
import { api } from '../../services/api';
import { Button } from '../core/Button';
import { Dialog } from '../core/Dialog';
import styles from './FamilyAccounts.module.css';
import { familyRoleLabels } from './Library/familyState';
import { PasswordChangeForm } from './PasswordChangeForm';

type Accounts = Awaited<ReturnType<typeof api.familyAccounts>>;
type Account = Accounts['accounts'][number];
type Change = (
  action: () => Promise<void>,
  message?: string,
  form?: HTMLFormElement,
) => Promise<void>;
const status = {
  pending: 'Pendiente',
  active: 'Activa',
  suspended: 'Suspendida',
  rejected: 'Rechazada',
};
const date = new Intl.DateTimeFormat('es', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function RoleOptions({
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

export function AccountGeneral({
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
              event.currentTarget,
            );
          }}
        >
          <label>
            Rol familiar
            <select
              name="role"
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

export function AccountSecurity({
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
