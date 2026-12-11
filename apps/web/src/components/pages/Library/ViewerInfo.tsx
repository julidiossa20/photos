import type { MediaItem } from '@photos/shared';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Icon } from '../../core/Icon';
import { Panel } from '../../core/Panel';
import { Tabs } from '../../core/Tabs';
import { AlbumSelection } from './AlbumSelection';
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
  const [value, setValue] = useState<T>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: retry restarts the failed request for this item.
  useEffect(() => {
    const request = new AbortController();
    void load(id, request.signal).then(
      (value) => {
        if (!request.signal.aborted) setValue(value);
      },
      (failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => request.abort();
  }, [id, load, retry]);
  if (error)
    return (
      <Feedback error>
        {error}{' '}
        <Button
          variant="secondary"
          onClick={() => {
            setError('');
            setRetry(retry + 1);
          }}
        >
          Reintentar
        </Button>
      </Feedback>
    );
  return value === undefined ? <Feedback>Cargando…</Feedback> : children(value);
}

function historyValue(value: unknown): string {
  if (typeof value === 'string') return value || 'Sin valor';
  if (Array.isArray(value))
    return value.map(historyValue).join(', ') || 'Sin valor';
  if (value && typeof value === 'object') {
    for (const key of ['name', 'text', 'value', 'instant', 'localTime'])
      if (key in value) {
        const part = (value as Record<string, unknown>)[key];
        if (typeof part === 'string') return part;
      }
  }
  return 'Sin valor';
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
                        <dt>{metadataLabels[field] ?? field}</dt>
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
                    .map((field) => metadataLabels[field] ?? field)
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
}: {
  item: MediaItem;
  manage: boolean;
  compare: boolean;
  active: ViewerTab;
  onTab: (tab: ViewerTab) => void;
}) {
  const [referencesVersion, setReferencesVersion] = useState(0);
  const [membershipVersion, setMembershipVersion] = useState(0);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState('');
  const removalRequest = useRef<AbortController>(undefined);
  useEffect(() => () => removalRequest.current?.abort(), []);
  async function removeReference(id: string) {
    if (
      !window.confirm(
        '¿Retirar este recuerdo del álbum? Se conservará el original.',
      )
    )
      return;
    const active = new AbortController();
    removalRequest.current = active;
    setRemoving(true);
    setRemoveError('');
    try {
      await api.changeAlbumItems(id, 'remove', [item.id], active.signal);
      if (!active.signal.aborted) {
        setReferencesVersion((version) => version + 1);
        setMembershipVersion((version) => version + 1);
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
        aria-labelledby={'viewer-info-' + visible.indexOf(selected)}
        className={styles.infoTab}
      >
        {selected === 'Información' && (
          <>
            <MediaInfo item={item} />
            {item.kind === 'photo' && !item.trashedAt && (
              <SimilarPhotos item={item} startOpen={compare} />
            )}
          </>
        )}
        {selected === 'Organización' && (
          <Panel>
            <h3>Carpetas y álbumes</h3>
            <p>Un mismo original puede aparecer en varios lugares.</p>
            {removeError && <Feedback error>{removeError}</Feedback>}
            <Resource
              key={referencesVersion}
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
                                    ? '/library?album=' + id
                                    : '/library/albums/folders/' + id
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
                              onClick={() => void removeReference(id)}
                            >
                              Retirar del álbum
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
                key={membershipVersion}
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
                            to={'/library/control?tarea=usuarios&member=' + id}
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
                            <Link key={id} to={'/library/albums/folders/' + id}>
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
                        {source.actor && ' · ' + source.actor}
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
                          {source.approver && ' por ' + source.approver}
                        </p>
                      )}
                      {source.captureSource && (
                        <p>Metadatos de captura · {source.captureSource}</p>
                      )}
                      {source.importId && (
                        <Link
                          to={'/library/manage?importacion=' + source.importId}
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
    </>
  );
}
