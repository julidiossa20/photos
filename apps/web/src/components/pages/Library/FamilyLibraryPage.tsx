import {
  type FamilyMember,
  familyRoleSchema,
  familyRoles,
} from '@photos/shared';
import { useEffect, useState } from 'react';
import { api, errorMessage, selectLibrary } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { PageHeading } from '../../core/PageHeading';
import { Panel } from '../../core/Panel';
import { HelpLink } from '../Help/HelpLink';
import { familyRoleLabels, useFamilyStatus } from './familyState';
import styles from './LibraryUpload.module.css';

export default function FamilyLibraryPage() {
  const { status, failed } = useFamilyStatus();
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<FamilyMember>();
  const admin = status?.role === 'administrator';

  useEffect(() => {
    if (!admin) return;
    const active = new AbortController();
    void api.familyMembers(active.signal).then(
      (value) => {
        if (!active.signal.aborted) setMembers(value);
      },
      (failure) => {
        if (!active.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => active.abort();
  }, [admin]);

  async function save(change: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await change();
      if (admin) setMembers(await api.familyMembers());
      setConfirm(undefined);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.management}>
      <PageHeading
        title="Biblioteca familiar"
        actions={<HelpLink article="family" topic="la biblioteca familiar" />}
      />
      {failed && (
        <Feedback error>No se pudo consultar la biblioteca familiar.</Feedback>
      )}
      {!status && !failed && <Feedback>Consultando tu membresía…</Feedback>}
      {error && <Feedback error>{error}</Feedback>}
      {status?.invited && (
        <Panel>
          <h2>Invitación pendiente</h2>
          <Button
            type="button"
            disabled={busy}
            onClick={() =>
              void save(async () => {
                await api.acceptFamily();
                const membership = await api.familyStatus();
                if (membership.role) selectLibrary(membership.role);
              })
            }
          >
            Aceptar y abrir biblioteca familiar
          </Button>
        </Panel>
      )}
      {status?.role && (
        <Panel>
          <p>Tu rol es {familyRoleLabels[status.role].toLowerCase()}.</p>
          <Button
            type="button"
            onClick={() => selectLibrary(status.role ?? undefined)}
          >
            Abrir biblioteca familiar
          </Button>
        </Panel>
      )}
      {status && !status.role && !status.invited && (
        <Panel>
          <p>La administración puede invitarte con el correo de tu cuenta.</p>
        </Panel>
      )}
      {admin && (
        <Panel>
          <h2>Miembros</h2>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const fields = new FormData(event.currentTarget);
              const role = familyRoleSchema.safeParse(fields.get('role'));
              if (role.success)
                void save(() =>
                  api.inviteFamilyMember(
                    String(fields.get('email')),
                    role.data,
                  ),
                );
            }}
          >
            <label>
              Correo de la cuenta{' '}
              <input name="email" type="email" maxLength={254} required />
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
          <ul className={styles.history}>
            {members.map((member) => (
              <li key={member.id}>
                <strong>{member.name}</strong>
                <span>
                  {member.email}
                  {member.accepted ? '' : ' · Invitación pendiente'}
                </span>
                <label>
                  Rol de {member.name}{' '}
                  <select
                    value={member.role}
                    disabled={busy}
                    onChange={(event) => {
                      const role = familyRoleSchema.safeParse(
                        event.target.value,
                      );
                      if (role.success)
                        void save(() =>
                          api.changeFamilyRole(member.id, role.data),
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
                <Button
                  type="button"
                  variant="subtle"
                  disabled={busy}
                  onClick={() => setConfirm(member)}
                >
                  Revocar acceso
                </Button>
              </li>
            ))}
          </ul>
          {confirm && (
            <div className={styles.actions}>
              <p>Revocar el acceso familiar de {confirm.name}.</p>
              <Button
                type="button"
                disabled={busy}
                onClick={() =>
                  void save(() => api.revokeFamilyMember(confirm.id))
                }
              >
                Confirmar revocación
              </Button>
              <Button
                type="button"
                variant="subtle"
                onClick={() => setConfirm(undefined)}
              >
                Cancelar
              </Button>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}
