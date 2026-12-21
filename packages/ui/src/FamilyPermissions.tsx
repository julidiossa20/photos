import type {
  FamilyPermissionChange,
  FamilyPermissionPage,
  FamilyPermissionRow,
} from '@photos/shared';
import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';

import { Button } from './Button';
import styles from './FamilyPermissions.module.css';
import { Feedback } from './Feedback';
import { Icon } from './Icon';

type Level = FamilyPermissionChange['level'];
export type PermissionService = {
  familyMemberPermissions(
    id: string,
    signal?: AbortSignal,
    offset?: number,
  ): Promise<FamilyPermissionPage>;
  folderPermissions(
    id: string,
    signal?: AbortSignal,
  ): Promise<(FamilyPermissionRow & { email?: string })[]>;
  setFamilyMemberPermissions(
    id: string,
    changes: FamilyPermissionChange[],
  ): Promise<void>;
  setFolderPermissions(
    id: string,
    changes: FamilyPermissionChange[],
  ): Promise<void>;
  mediaUrl(id: string, variant: 'thumbnail'): string;
};
const errorMessage = (cause: unknown) =>
  cause instanceof Error
    ? cause.message
    : 'No pudimos consultar o guardar los permisos.';

export function PermissionFields({
  rows,
  changes,
  onChange,
}: {
  rows: (FamilyPermissionRow & { email?: string })[];
  changes: Record<string, Level>;
  onChange(id: string, level: Level): void;
}) {
  const group = useId();
  return (
    <div className={styles.permissionRows}>
      {rows.map((entry) => {
        const value = entry.id in changes ? changes[entry.id] : entry.level;
        return (
          <fieldset key={entry.id} className={styles.permissionRow}>
            <legend>
              <Icon name={entry.email ? 'info' : 'folder'} /> {entry.name}
              {entry.application &&
                ` · ${entry.application === 'photos' ? 'Photos' : 'Documents'}`}
              {entry.email && ` · ${entry.email}`}
            </legend>
            <div className={styles.permissionChoices}>
              {(
                [
                  [null, 'Sin acceso'],
                  ['view', 'Consultar'],
                  ['organize', 'Organizar'],
                ] as const
              ).map(([level, title]) => (
                <label key={title}>
                  <input
                    type="radio"
                    name={group + entry.id}
                    checked={value === level}
                    onChange={() => onChange(entry.id, level)}
                  />
                  <span>{title}</span>
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}

export function FamilyPermissions({
  member,
  folder,
  onDirty,
  api,
  application,
  portal = false,
}: {
  member?: string;
  folder?: string;
  onDirty?: (dirty: boolean) => void;
  api: PermissionService;
  application?: 'photos' | 'documents';
  portal?: boolean;
}) {
  const [rows, setRows] =
    useState<(FamilyPermissionRow & { email?: string })[]>();
  const [offset, setOffset] = useState(0);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [saved, setSaved] = useState(false);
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
      ? api.familyMemberPermissions(member, active.signal, offset)
      : folder
        ? api.folderPermissions(folder, active.signal).then((people) => ({
            folders: people,
            visibleCount: undefined,
            photos: [],
            nextOffset: null,
          }))
        : Promise.resolve({
            folders: [],
            visibleCount: undefined,
            photos: [],
            nextOffset: null,
          });
    void pending.then(
      ({ folders, visibleCount, photos, nextOffset }) => {
        if (!active.signal.aborted) {
          setRows(
            application
              ? folders.filter(
                  (entry) => (entry.application ?? 'photos') === application,
                )
              : folders,
          );
          setVisible(visibleCount);
          setPhotos(photos);
          setNextOffset(nextOffset ?? null);
        }
      },
      (failure) => {
        if (!active.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => active.abort();
  }, [member, folder, revision, offset, api, application]);
  const edits = Object.entries(changes).map(([id, level]) => ({ id, level }));
  const dirty = edits.length > 0;
  useEffect(() => {
    onDirty?.(dirty);
    return () => onDirty?.(false);
  }, [dirty, onDirty]);
  useEffect(() => {
    if (!dirty) return;
    function leave(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    function follow(event: MouseEvent) {
      const target = event.target;
      if (
        !(target instanceof Element) ||
        !target.closest('a[href]') ||
        event.metaKey ||
        event.ctrlKey
      )
        return;
      if (
        !window.confirm(
          'Tienes cambios de permisos sin guardar. ¿Quieres salir?',
        )
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    window.addEventListener('beforeunload', leave);
    document.addEventListener('click', follow, true);
    return () => {
      window.removeEventListener('beforeunload', leave);
      document.removeEventListener('click', follow, true);
    };
  }, [dirty]);
  async function save() {
    setBusy(true);
    setError('');
    try {
      if (member) await api.setFamilyMemberPermissions(member, edits);
      else if (folder) await api.setFolderPermissions(folder, edits);
      setChanges({});
      setSaved(true);
      setOffset(0);
      setRevision((value) => value + 1);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      {saved && <Feedback>Permisos guardados.</Feedback>}
      <h3>{member ? 'Carpetas principales' : 'Personas autorizadas'}</h3>
      {visible !== undefined && application !== 'documents' && (
        <p>
          Con sus permisos actuales puede consultar {visible} fotos y vídeos.
          Los accesos también se aplican a las subcarpetas y los álbumes
          internos.
        </p>
      )}
      {member && rows && (
        <p>
          {rows.filter((row) => row.level).length} carpetas autorizadas ·{' '}
          {rows.filter((row) => row.level === 'organize').length} con
          organización
        </p>
      )}
      {application !== 'documents' && (photos.length > 0 || offset > 0) && (
        <details>
          <summary>Ver una muestra del acceso efectivo</summary>
          <ul className={styles.effectivePhotos}>
            {photos.map(({ id, name }) => (
              <li key={id}>
                <Link reloadDocument={portal} to={`/library/${id}`}>
                  <img
                    src={api.mediaUrl(id, 'thumbnail')}
                    alt=""
                    loading="lazy"
                  />
                  {name}
                </Link>
              </li>
            ))}
          </ul>
          {offset > 0 && (
            <Button
              variant="secondary"
              onClick={() => setOffset(Math.max(0, offset - 12))}
            >
              Anterior
            </Button>
          )}
          {nextOffset != null && (
            <Button variant="secondary" onClick={() => setOffset(nextOffset)}>
              Siguiente
            </Button>
          )}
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
            onChange={(id, level) => {
              setSaved(false);
              setChanges((previous) => {
                const copy = { ...previous };
                if (rows.find((row) => row.id === id)?.level === level)
                  delete copy[id];
                else copy[id] = level;
                return copy;
              });
            }}
          />
          {edits.some(({ level }) => level) && (
            <p>
              Conceder acceso puede ampliar quién ve el contenido de la carpeta.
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
