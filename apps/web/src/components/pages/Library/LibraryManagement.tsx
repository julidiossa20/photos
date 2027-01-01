import { EmptyState } from '@photos/ui/EmptyState';
import type { MediaManagement } from '@photos/shared';
import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  android,
  api,
  canManageLibrary,
  errorMessage,
} from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { PageHeading } from '../../core/PageHeading';
import { Panel } from '../../core/Panel';
import { HelpLink } from '../Help/HelpLink';
import { LibraryUpload } from './LibraryUpload';
import styles from './LibraryUpload.module.css';
import { TakeoutImport } from './TakeoutImport';

const jobStatus = {
  running: 'En curso',
  cancelled: 'Cancelada',
  finished: 'Terminada',
  failed: 'Con errores',
  interrupted: 'Interrumpida',
};
const size = new Intl.NumberFormat('es', { maximumFractionDigits: 2 });
const date = new Intl.DateTimeFormat('es', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function LibraryManagement() {
  const manage = canManageLibrary();
  const location = useLocation();
  const importId =
    new URLSearchParams(location.search).get('importacion') ?? undefined;
  const [data, setData] = useState<MediaManagement>();
  const [error, setError] = useState('');
  const [source, setSource] = useState<'files' | 'takeout'>(
    location.hash === '#upload' ? 'files' : 'takeout',
  );
  const load = useCallback((signal?: AbortSignal) => {
    setError('');
    void api
      .mediaManagement(signal)
      .then((value) => {
        if (!signal?.aborted) setData(value);
      })
      .catch((failure) => {
        if (!signal?.aborted) setError(errorMessage(failure));
      });
  }, []);
  const refresh = useCallback(() => load(), [load]);
  useEffect(() => {
    const request = new AbortController();
    if (manage) load(request.signal);
    return () => request.abort();
  }, [load, manage]);
  useEffect(() => {
    if (importId) setSource('takeout');
    else if (location.hash === '#upload') setSource('files');
  }, [importId, location.hash]);

  if (!manage)
    return (
      <div className={styles.management}>
        <PageHeading
          title="Subir fotografías y vídeos"
          actions={<HelpLink article="family" topic="las aportaciones" />}
        />
        <div id="upload">
          <LibraryUpload />
        </div>
        <ButtonLink to="/library/family" variant="secondary">
          Mis aportaciones y solicitudes
        </ButtonLink>
      </div>
    );

  return (
    <div className={styles.management}>
      <PageHeading
        title="Administrar biblioteca"
        actions={
          <>
            <ButtonLink to="/library" variant="secondary">
              Volver a la biblioteca
            </ButtonLink>
            <HelpLink article="imports" topic="importaciones" />
          </>
        }
      />
      <div className={styles.sections}>
        <fieldset
          className={styles.importSource}
          aria-label="Tipo de importación"
        >
          <div className={styles.actions}>
            <Button
              type="button"
              variant={source === 'files' ? undefined : 'secondary'}
              aria-pressed={source === 'files'}
              onClick={() => setSource('files')}
            >
              Archivos individuales
            </Button>
            <Button
              type="button"
              variant={source === 'takeout' ? undefined : 'secondary'}
              aria-pressed={source === 'takeout'}
              onClick={() => setSource('takeout')}
            >
              Carpetas
            </Button>
          </div>
        </fieldset>
        {source === 'files' ? (
          <div id="upload">
            {android ? (
              <LibraryUpload onImported={refresh} />
            ) : (
              <TakeoutImport onImported={refresh} filesOnly />
            )}
          </div>
        ) : (
          <TakeoutImport
            key={importId}
            onImported={refresh}
            importId={importId}
          />
        )}
        {error && <Feedback error>{error}</Feedback>}
        {!data && !error && <Feedback>Cargando información…</Feedback>}
        {data && (
          <>
            <Panel>
              <h2>Almacenamiento</h2>
              <p>
                {data.originals} originales ·{' '}
                {size.format(data.bytes / 1024 ** 2)} MiB
              </p>
              <ButtonLink
                to={android ? '/library/storage' : '/auth/?view=storage'}
                reloadDocument={!android}
                variant="secondary"
              >
                Abrir Almacenamiento
              </ButtonLink>
            </Panel>
            <Panel>
              <h2>Importaciones Takeout</h2>
              {data.jobs.length ? (
                <ul className={styles.history}>
                  {data.jobs.map((job) => (
                    <li key={job.id}>
                      <strong>{jobStatus[job.status]}</strong>
                      <span>
                        {job.completed} de {job.total} archivos
                      </span>
                      <time dateTime={job.updatedAt}>
                        {date.format(new Date(job.updatedAt))}
                      </time>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState title="Aún no hay importaciones de Takeout." />
              )}
            </Panel>
          </>
        )}
      </div>
    </div>
  );
}
