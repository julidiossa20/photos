import type { MediaManagement } from '@photos/shared';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { PageHeading } from '../../core/PageHeading';
import { Panel } from '../../core/Panel';

const jobStatus = {
  running: 'En curso',
  cancelled: 'Cancelada',
  finished: 'Terminada',
  failed: 'Con errores',
};
const size = new Intl.NumberFormat('es', { maximumFractionDigits: 2 });
const date = new Intl.DateTimeFormat('es', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function LibraryManagement() {
  const [data, setData] = useState<MediaManagement>();
  const [error, setError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    void api
      .mediaManagement(request.signal)
      .then((value) => {
        if (!request.signal.aborted) setData(value);
      })
      .catch((failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      });
    return () => request.abort();
  }, []);

  return (
    <>
      <PageHeading
        title="Administrar biblioteca"
        actions={
          <ButtonLink to="/library" variant="secondary">
            Volver a la biblioteca
          </ButtonLink>
        }
      />
      {error && <Feedback error>{error}</Feedback>}
      {!data && !error && <Feedback>Cargando información…</Feedback>}
      {data && (
        <Panel>
          <h2>Almacenamiento</h2>
          <p>
            {data.originals} originales · {size.format(data.bytes / 1024 ** 2)}{' '}
            MiB
          </p>
          <h2>Importaciones Takeout</h2>
          {data.jobs.length ? (
            <ul>
              {data.jobs.map((job) => (
                <li key={job.id}>
                  {jobStatus[job.status]} · {job.completed} de {job.total}{' '}
                  archivos · {date.format(new Date(job.updatedAt))}
                </li>
              ))}
            </ul>
          ) : (
            <p>Aún no hay importaciones de Takeout.</p>
          )}
        </Panel>
      )}
    </>
  );
}
