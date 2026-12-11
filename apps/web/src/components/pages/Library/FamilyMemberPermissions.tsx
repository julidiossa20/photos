import type {
  FamilyPermissionChange,
  FamilyPermissionRow,
} from '@photos/shared';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import styles from '../FamilyAccounts.module.css';

type Level = FamilyPermissionChange['level'];

export function PermissionFields({
  rows,
  changes,
  onChange,
}: {
  rows: (FamilyPermissionRow & { email?: string })[];
  changes: Record<string, Level>;
  onChange(id: string, level: Level): void;
}) {
  return (
    <div className={styles.requests}>
      {rows.map((entry) => (
        <label key={entry.id}>
          {entry.name}
          {entry.email && ` · ${entry.email}`}{' '}
          <select
            value={
              (entry.id in changes ? changes[entry.id] : entry.level) ?? ''
            }
            onChange={(event) => {
              const value = event.currentTarget.value;
              onChange(
                entry.id,
                value === 'organize' || value === 'view' ? value : null,
              );
            }}
          >
            <option value="">Sin acceso</option>
            <option value="view">Consultar</option>
            <option value="organize">Organizar</option>
          </select>
        </label>
      ))}
    </div>
  );
}

export function FamilyPermissions({
  member,
  folder,
}: {
  member?: string;
  folder?: string;
}) {
  const [rows, setRows] =
    useState<(FamilyPermissionRow & { email?: string })[]>();
  const [visible, setVisible] = useState<number>();
  const [photos, setPhotos] = useState<{ id: string; name: string }[]>([]);
  const [changes, setChanges] = useState<Record<string, Level>>({});
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (revision) setRows(undefined);
    const active = new AbortController();
    const pending = member
      ? api.familyMemberPermissions(member, active.signal)
      : folder
        ? api.folderPermissions(folder, active.signal).then((people) => ({
            folders: people,
            visibleCount: undefined,
            photos: [],
          }))
        : Promise.resolve({ folders: [], visibleCount: undefined, photos: [] });
    void pending.then(
      ({ folders, visibleCount, photos }) => {
        if (!active.signal.aborted) {
          setRows(folders);
          setVisible(visibleCount);
          setPhotos(photos);
        }
      },
      (failure) => {
        if (!active.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => active.abort();
  }, [member, folder, revision]);
  const edits = Object.entries(changes).map(([id, level]) => ({ id, level }));
  async function save() {
    setBusy(true);
    setError('');
    try {
      if (member) await api.setFamilyMemberPermissions(member, edits);
      else if (folder) await api.setFolderPermissions(folder, edits);
      setChanges({});
      setRevision((value) => value + 1);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <h3>{member ? 'Carpetas principales' : 'Personas autorizadas'}</h3>
      {visible !== undefined && (
        <p>
          En Mi perfil puede consultar {visible} fotos y vídeos. Los accesos
          también se aplican a las subcarpetas y los álbumes internos.
        </p>
      )}
      {photos.length > 0 && (
        <details>
          <summary>Ver una muestra del acceso efectivo</summary>
          <ul>
            {photos.map(({ id, name }) => (
              <li key={id}>{name}</li>
            ))}
          </ul>
        </details>
      )}
      {error && <Feedback error>{error}</Feedback>}
      {!rows && !error && <Feedback>Cargando permisos…</Feedback>}
      {rows?.length === 0 && (
        <p>
          {member
            ? 'Crea una carpeta principal para asignarle acceso.'
            : 'No hay cuentas activas.'}
        </p>
      )}
      {rows && rows.length > 0 && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <PermissionFields
            rows={rows}
            changes={changes}
            onChange={(id, level) =>
              setChanges((previous) => ({ ...previous, [id]: level }))
            }
          />
          {edits.some(({ level }) => level) && (
            <p>
              Conceder acceso puede ampliar quién ve las fotos y los vídeos de
              la carpeta.
            </p>
          )}
          <Button type="submit" disabled={busy || edits.length === 0}>
            Guardar permisos
          </Button>
        </form>
      )}
    </section>
  );
}
