import type { MediaItem } from '@photos/shared';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { android, api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Dialog } from '../../core/Dialog';
import { Feedback } from '../../core/Feedback';
import { Icon } from '../../core/Icon';
import { Panel } from '../../core/Panel';
import { Tabs } from '../../core/Tabs';
import { AlbumSelection } from './AlbumSelection';
import { CollectionPicker, type FolderDestination } from './CollectionPicker';
import { MediaInfo } from './MediaInfo';
import styles from './MediaViewer.module.css';
import { metadataLabels } from './MetadataEditor';
import { SimilarPhotos } from './SimilarPhotos';

const tabs = [
  'Información',
  'Organización',
  'Acceso',
  'Origen',
  'Actividad',
] as const;
export type ViewerTab = (typeof tabs)[number];

const date = new Intl.DateTimeFormat('es', {
  dateStyle: 'medium',
  timeStyle: 'short',
});
const actions: Record<string, string> = {
  metadata: 'Edición de metadatos',
  incorporated: 'Incorporación de una procedencia',
  approved: 'Aportación aprobada',
  removal_requested: 'Eliminación solicitada',
  removal_decided: 'Solicitud de eliminación revisada',
  trashed: 'Envío a Papelera',
  restored: 'Restauración desde Papelera',
  referenceAdded: 'Referencia añadida',
  referenceRemoved: 'Referencia retirada',
  groupCreated: 'Foto incorporada a un grupo',
  organizationMoved: 'Cambio de carpeta o álbum',
  groupRepresentative: 'Cambio de fotografía representativa',
  groupRemoved: 'Grupo disuelto',
};
const methods: Record<string, string> = {
  takeout: 'Google Takeout',
  upload: 'Subida directa',
  loose: 'Archivos individuales',
  contribution: 'Aportación familiar',
};

function Resource<T>({
  id,
  load,
  children,
}: {
  id: string;
  load: (id: string, signal?: AbortSignal) => Promise<T>;
  children: (value: T) => ReactNode;
}) {
  const [response, setResponse] = useState<{
    id: string;
    retry: number;
    value?: T;
    error?: string;
  }>();
  const [retry, setRetry] = useState(0);
  const current =
    response?.id === id && response.retry === retry ? response : undefined;
  useEffect(() => {
    const request = new AbortController();
    void load(id, request.signal).then(
      (value) => {
        if (!request.signal.aborted) setResponse({ id, retry, value });
      },
      (failure) => {
        if (!request.signal.aborted)
          setResponse({ id, retry, error: errorMessage(failure) });
      },
    );
    return () => request.abort();
  }, [id, load, retry]);
  if (current?.error)
    return (
      <Feedback error>
        {current.error}{' '}
        <Button variant="secondary" onClick={() => setRetry(retry + 1)}>
          Reintentar
        </Button>
      </Feedback>
    );
  return current?.value === undefined ? (
    <Feedback>Cargando…</Feedback>
  ) : (
    children(current.value)
  );
}

const historyFields: Record<string, string> = {
  ...metadataLabels,
  referenceAdded: 'Destino añadido',
  referenceRemoved: 'Destino retirado',
  organizationMoved: 'Ubicación en la biblioteca',
  archived: 'Archivo',
};

function historyValue(value: unknown): string {
  if (value === null || value === '') return 'Sin valor';
  if (typeof value === 'boolean') return value ? 'Sí' : 'No';
  if (typeof value === 'number')
    return new Intl.NumberFormat('es', { maximumFractionDigits: 6 }).format(
      value,
    );
  if (typeof value === 'string') {
    if (
      /^\d{4}-\d{2}-\d{2}T.*Z$/.test(value) &&
      Number.isFinite(Date.parse(value))
    )
      return date.format(new Date(value));
    return /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)
      ? 'Referencia registrada'
      : value;
  }
  if (Array.isArray(value))
    return value.length ? value.map(historyValue).join(', ') : 'Sin valores';
  if (value && typeof value === 'object') {
    const item = value as Record<string, unknown>;
    if (typeof item.latitude === 'number' && typeof item.longitude === 'number')
      return `${historyValue(item.latitude)} / ${historyValue(item.longitude)}`;
    for (const key of [
      'name',
      'text',
      'value',
      'instant',
      'localTime',
      'title',
    ])
      if (typeof item[key] === 'string') return historyValue(item[key]);
  }
  return 'Desconocido';
}

function Activity({ id }: { id: string }) {
  const [offset, setOffset] = useState(0);
  const [page, setPage] =
    useState<Awaited<ReturnType<typeof api.mediaActivity>>>();
  const [error, setError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    void api.mediaActivity(id, offset, request.signal).then(
      (value) => {
        if (!request.signal.aborted) setPage(value);
      },
      (failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => request.abort();
  }, [id, offset]);
  function navigate(offset: number) {
    setPage(undefined);
    setError('');
    setOffset(offset);
  }
  return (
    <Panel>
      <h3>Historial del recuerdo</h3>
      {error ? (
        <Feedback error>{error}</Feedback>
      ) : (
        !page && <Feedback>Cargando actividad…</Feedback>
      )}
      {page?.items.length === 0 && <p>No hay actividad registrada.</p>}
      {!!page?.items.length && (
        <ol className={styles.activity}>
          {page.items.map(({ id, at, actor, action, fields, changes }) => (
            <li key={id}>
              <strong>{actions[action] ?? action}</strong>
              <time dateTime={at}>{date.format(new Date(at))}</time>
              {actor && <span>{actor}</span>}
              {changes && (
                <details>
                  <summary>Ver cambios</summary>
                  <dl>
                    {Object.entries(changes).map(([field, change]) => (
                      <div key={field}>
                        <dt>{historyFields[field] ?? 'Dato actualizado'}</dt>
                        <dd>
                          {historyValue(change.before)} →{' '}
                          {historyValue(change.after)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </details>
              )}
              {!!fields.length && (
                <span>
                  {fields
                    .map((field) => historyFields[field] ?? 'Dato actualizado')
                    .join(', ')}
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
      {offset > 0 && (
        <Button
          variant="secondary"
          onClick={() => navigate(Math.max(0, offset - 20))}
        >
          Más reciente
        </Button>
      )}
      {page?.next != null && (
        <Button
          variant="secondary"
          onClick={() => {
            if (page.next != null) navigate(page.next);
          }}
        >
          Más antigua
        </Button>
      )}
    </Panel>
  );
}

export function ViewerInfo({
  item,
  manage,
  compare,
  active,
  onTab,
  onChange,
}: {
  item: MediaItem;
  manage: boolean;
  compare: boolean;
  active: ViewerTab;
  onTab: (tab: ViewerTab) => void;
  onChange: (item: MediaItem) => void;
}) {
  const [referencesVersion, setReferencesVersion] = useState(0);
  const [membershipVersion, setMembershipVersion] = useState(0);
  const [removal, setRemoval] = useState<{
    id: string;
    kind: 'album' | 'folder';
    name: string;
  }>();
  const [folderDialog, setFolderDialog] = useState(false);
  const [folder, setFolder] = useState<FolderDestination>();
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState('');
  const removalRequest = useRef<AbortController>(undefined);
  useEffect(() => () => removalRequest.current?.abort(), []);
  async function removeReference(target: {
    id: string;
    kind: 'album' | 'folder';
  }) {
    const active = new AbortController();
    removalRequest.current = active;
    setRemoving(true);
    setRemoveError('');
    try {
      if (target.kind === 'album')
        await api.changeAlbumItems(
          target.id,
          'remove',
          [item.id],
          active.signal,
        );
      else
        await api.setFolderReference(
          item.id,
          target.id,
          'remove',
          active.signal,
        );
      if (!active.signal.aborted) {
        setRemoval(undefined);
        setReferencesVersion((version) => version + 1);
        setMembershipVersion((version) => version + 1);
      }
    } catch (failure) {
      if (!active.signal.aborted) setRemoveError(errorMessage(failure));
    } finally {
      if (!active.signal.aborted) setRemoving(false);
    }
  }
  async function addFolder() {
    if (!folder?.id) return;
    const active = new AbortController();
    removalRequest.current = active;
    setRemoving(true);
    setRemoveError('');
    try {
      await api.setFolderReference(item.id, folder.id, 'add', active.signal);
      if (!active.signal.aborted) {
        setFolderDialog(false);
        setReferencesVersion((version) => version + 1);
      }
    } catch (failure) {
      if (!active.signal.aborted) setRemoveError(errorMessage(failure));
    } finally {
      if (!active.signal.aborted) setRemoving(false);
    }
  }
  const visible = tabs.filter((tab) => tab !== 'Acceso' || manage);
  const selected = visible.includes(active) ? active : 'Información';
  return (
    <>
      <Tabs
        id="viewer-info"
        label="Sobre este recuerdo"
        items={visible}
        selected={selected}
        onChange={onTab}
      />
      <div
        role="tabpanel"
        id="viewer-info-panel"
        aria-labelledby={`viewer-info-${visible.indexOf(selected)}`}
        className={styles.infoTab}
      >
        {selected === 'Información' && (
          <>
            <MediaInfo item={item} manage={manage} onChange={onChange} />
            {item.kind === 'photo' && !item.trashedAt && (
              <SimilarPhotos item={item} startOpen={compare} />
            )}
          </>
        )}
        {selected === 'Organización' && (
          <Panel>
            <h3>Carpetas y álbumes</h3>
            <p>Un mismo original puede aparecer en varios lugares.</p>
            {manage && !item.trashedAt && (
              <Button
                variant="secondary"
                onClick={() => {
                  setFolder(undefined);
                  setRemoveError('');
                  setFolderDialog(true);
                }}
              >
                Añadir a una carpeta
              </Button>
            )}
            {removeError && <Feedback error>{removeError}</Feedback>}
            <Resource
              key={`references-${referencesVersion}`}
              id={item.id}
              load={api.mediaReferences}
            >
              {(references) =>
                references.length ? (
                  <ul className={styles.references}>
                    {references.map(({ id, kind, path, smart, canRemove }) => (
                      <li key={id}>
                        <Icon name={kind === 'folder' ? 'folder' : 'albums'} />
                        <span>
                          {path.map(({ id, name }, index) => (
                            <span key={id}>
                              {index > 0 && ' / '}
                              <Link
                                to={
                                  kind === 'album' && index === path.length - 1
                                    ? `/library?album=${id}`
                                    : `/library/albums/folders/${id}`
                                }
                              >
                                {name}
                              </Link>
                            </span>
                          ))}
                          {kind === 'album' && smart && ' · Álbum inteligente'}
                          {canRemove && !item.trashedAt && (
                            <Button
                              variant="subtle"
                              disabled={removing}
                              onClick={() =>
                                setRemoval({
                                  id,
                                  kind,
                                  name: path.at(-1)?.name ?? 'destino',
                                })
                              }
                            >
                              {kind === 'album'
                                ? 'Retirar del álbum'
                                : 'Retirar de la carpeta'}
                            </Button>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>No hay referencias visibles.</p>
                )
              }
            </Resource>
            {!item.trashedAt && (
              <AlbumSelection
                key={`membership-${membershipVersion}`}
                onAdded={() => setReferencesVersion((version) => version + 1)}
                ids={[item.id]}
                mediaId={item.id}
                readOnly={!manage}
              />
            )}
          </Panel>
        )}
        {selected === 'Acceso' && (
          <Panel>
            <h3>Quién puede consultar este recuerdo</h3>
            <Resource id={item.id} load={api.mediaAccess}>
              {(accounts) =>
                accounts.length ? (
                  <ul className={styles.activity}>
                    {accounts.map(
                      ({
                        id,
                        name,
                        administrator,
                        visible,
                        hidden,
                        pending,
                        folders,
                      }) => (
                        <li key={id}>
                          <Link
                            to={
                              android
                                ? `/library/control?tarea=usuarios&member=${id}`
                                : `/auth/?view=accounts&person=${id}`
                            }
                            reloadDocument={!android}
                          >
                            {name}
                          </Link>
                          <span>
                            {administrator && 'Administrador · '}
                            {visible
                              ? 'Visible en Mi perfil'
                              : hidden
                                ? 'Oculto en Mi perfil'
                                : 'Sin acceso en Mi perfil'}
                            {pending && ' · Solicitud pendiente'}
                          </span>
                          {folders.map(({ id, name, level }) => (
                            <Link key={id} to={`/library/albums/folders/${id}`}>
                              {name} ·{' '}
                              {level === 'organize' ? 'Organizar' : 'Consultar'}
                            </Link>
                          ))}
                        </li>
                      ),
                    )}
                  </ul>
                ) : (
                  <p>No hay destinatarios con acceso registrado.</p>
                )
              }
            </Resource>
          </Panel>
        )}
        {selected === 'Origen' && (
          <Panel>
            <h3>Incorporación a Photos</h3>
            <Resource id={item.id} load={api.mediaOrigin}>
              {({ importedAt, sources }) => (
                <>
                  <p>{item.originalName}</p>
                  {importedAt && (
                    <p>
                      Fecha de incorporación{' '}
                      <time dateTime={importedAt}>
                        {date.format(new Date(importedAt))}
                      </time>
                    </p>
                  )}
                  {sources.map((source) => (
                    <section key={source.id} className={styles.originSource}>
                      <h4>{methods[source.method] ?? 'Archivo incorporado'}</h4>
                      <p>
                        {source.originalName}
                        {source.actor && ` · ${source.actor}`}
                      </p>
                      {source.relativePath && <p>{source.relativePath}</p>}
                      {source.importedAt && (
                        <time dateTime={source.importedAt}>
                          {date.format(new Date(source.importedAt))}
                        </time>
                      )}
                      {source.approvedAt && (
                        <p>
                          Aprobada {date.format(new Date(source.approvedAt))}
                          {source.approver && ` por ${source.approver}`}
                        </p>
                      )}
                      {source.captureSource && (
                        <p>Metadatos de captura · {source.captureSource}</p>
                      )}
                      {source.importId && (
                        <Link
                          to={`/library/manage?importacion=${source.importId}`}
                        >
                          Abrir informe de importación
                        </Link>
                      )}
                      {(source.mime || source.sha256) && (
                        <details>
                          <summary>Detalles técnicos</summary>
                          {source.mime && <p>{source.mime}</p>}
                          {source.sha256 && (
                            <p>
                              SHA-256 <code>{source.sha256}</code>
                            </p>
                          )}
                        </details>
                      )}
                    </section>
                  ))}
                </>
              )}
            </Resource>
          </Panel>
        )}
        {selected === 'Actividad' && <Activity id={item.id} />}
      </div>
      {folderDialog && (
        <Dialog
          title="Añadir a una carpeta"
          onClose={() => {
            if (!removing) setFolderDialog(false);
          }}
        >
          <p>
            Las personas con acceso a la carpeta podrán consultar este recuerdo.
          </p>
          <CollectionPicker
            disabled={removing}
            choice={{
              kind: 'folder',
              excluded: [],
              destination: folder,
              onChoose: setFolder,
            }}
          />
          {removeError && <Feedback error>{removeError}</Feedback>}
          <Button
            disabled={!folder?.id || removing}
            onClick={() => void addFolder()}
          >
            Añadir referencia
          </Button>
        </Dialog>
      )}
      {removal && (
        <Dialog
          title="Retirar el recuerdo"
          onClose={() => {
            if (!removing) setRemoval(undefined);
          }}
        >
          <p>
            Se retirará de <strong>{removal.name}</strong>. Se conservarán el
            original y las demás referencias.
          </p>
          {removeError && <Feedback error>{removeError}</Feedback>}
          <div className={styles.locationActions}>
            <Button
              variant="secondary"
              disabled={removing}
              onClick={() => setRemoval(undefined)}
            >
              Cancelar
            </Button>
            <Button
              variant="danger"
              disabled={removing}
              onClick={() => void removeReference(removal)}
            >
              Retirar referencia
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
