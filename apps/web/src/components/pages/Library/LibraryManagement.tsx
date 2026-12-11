import type { MediaManagement } from '@photos/shared';
import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  android,
  api,
  errorMessage,
  selectedLibrary,
} from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { PageHeading } from '../../core/PageHeading';
import { Panel } from '../../core/Panel';
import { HelpLink } from '../Help/HelpLink';
import { useFamilyStatus } from './familyState';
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
  const { status } = useFamilyStatus();
  const family = selectedLibrary() === 'family';
  const location = useLocation();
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
    load(request.signal);
    return () => request.abort();
  }, [load]);
  useEffect(() => {
    if (location.hash === '#upload') setSource('files');
  }, [location.hash]);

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
      {family && (!status?.role || status.role === 'reader') ? (
        <Feedback>
          Tu cuenta necesita permiso de colaboración para importar a la
          biblioteca familiar.
        </Feedback>
      ) : (
        <div className={styles.sections}>
          <Panel>
            <h2>Nueva importación</h2>
            <p>
              Destino de la importación:{' '}
              <strong>
                {family ? 'Biblioteca familiar' : 'Biblioteca privada'}
              </strong>
            </p>
            {family && status?.role === 'collaborator' && (
              <p>
                Los archivos se enviarán a la bandeja de aportaciones para
                revisión.
              </p>
            )}
            <fieldset className={styles.importSource}>
              <legend>Tipo de importación</legend>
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
                  Carpetas y ZIP
                </Button>
              </div>
            </fieldset>
          </Panel>
          {source === 'files' ? (
            <div id="upload">
              {android ? (
                <LibraryUpload onImported={refresh} />
              ) : (
                <TakeoutImport onImported={refresh} filesOnly />
              )}
            </div>
          ) : (
            <TakeoutImport onImported={refresh} />
          )}
          {error && <Feedback error>{error}</Feedback>}
          {!data && !error && <Feedback>Cargando información…</Feedback>}
          {data && (
            <>
              {(!family || status?.role === 'administrator') && (
                <Panel>
                  <h2>Almacenamiento</h2>
                  <p>
                    {data.originals} originales ·{' '}
                    {size.format(data.bytes / 1024 ** 2)} MiB
                  </p>
                  <ButtonLink to="/library/storage" variant="secondary">
                    Abrir Almacenamiento
                  </ButtonLink>
                </Panel>
              )}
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
                  <p>Aún no hay importaciones de Takeout.</p>
                )}
              </Panel>
            </>
          )}
        </div>
      )}
    </div>
  );
}
