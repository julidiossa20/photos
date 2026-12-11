import type { FamilyMember } from '@photos/shared';
import { useEffect, useState } from 'react';
import { api, errorMessage, selectedFamilyRole } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';

export function FamilyAccessControl({
  kind,
  id,
  management = false,
}: {
  kind: 'photos' | 'albums' | 'folders';
  id: string;
  management?: boolean;
}) {
  if (!management && selectedFamilyRole() !== 'administrator') return null;
  return <AccessForm key={id} kind={kind} id={id} />;
}

function AccessForm({
  kind,
  id,
}: {
  kind: 'photos' | 'albums' | 'folders';
  id: string;
}) {
  const [opened, setOpened] = useState(false);
  const [members, setMembers] = useState<FamilyMember[]>();
  const [allowed, setAllowed] = useState<string[]>([]);
  const [restricted, setRestricted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!opened) return;
    const active = new AbortController();
    void Promise.all([
      api.familyMembers(active.signal),
      api.familyAccess(kind, id, active.signal),
    ]).then(
      ([accounts, access]) => {
        if (active.signal.aborted) return;
        setMembers(
          accounts.filter(
            (member) => member.accepted && member.role !== 'administrator',
          ),
        );
        setAllowed(access.members ?? []);
        setRestricted(access.members !== null);
      },
      (failure) => {
        if (!active.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => active.abort();
  }, [opened, kind, id]);

  async function save() {
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      await api.setFamilyAccess(kind, id, restricted ? allowed : null);
      setSaved(true);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <details
      onToggle={(event) => {
        if (event.currentTarget.open) setOpened(true);
      }}
    >
      <summary>Acceso familiar</summary>
      {error && <Feedback error>{error}</Feedback>}
      {opened && !members && !error && (
        <Feedback>Consultando el acceso…</Feedback>
      )}
      {members && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy) void save();
          }}
        >
          <label>
            <input
              type="checkbox"
              checked={restricted}
              onChange={(event) => setRestricted(event.target.checked)}
            />{' '}
            Asignar acceso a miembros elegidos
          </label>
          {restricted && (
            <fieldset>
              <legend>Miembros autorizados</legend>
              {members.map((member) => (
                <label key={member.id}>
                  <input
                    type="checkbox"
                    checked={allowed.includes(member.id)}
                    onChange={(event) =>
                      setAllowed(
                        event.target.checked
                          ? [...allowed, member.id]
                          : allowed.filter((id) => id !== member.id),
                      )
                    }
                  />{' '}
                  {member.name}
                </label>
              ))}
            </fieldset>
          )}
          <Button type="submit" disabled={busy}>
            Guardar acceso
          </Button>
          {saved && <Feedback>Acceso guardado.</Feedback>}
        </form>
      )}
    </details>
  );
}
