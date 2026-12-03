import type { PhotoMatches } from '@photos/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { Panel } from '../../core/Panel';

export function SimilarPhotos({ id }: { id: string }) {
  const [requested, setRequested] = useState(false);
  const [result, setResult] = useState<PhotoMatches>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!requested) return;
    const request = new AbortController();
    void api
      .getSimilarPhotos(id, request.signal)
      .then(setResult)
      .catch((failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      });
    return () => request.abort();
  }, [id, requested]);
  return (
    <Panel>
      {!requested && (
        <Button variant="secondary" onClick={() => setRequested(true)}>
          Buscar fotos similares
        </Button>
      )}
      {requested && !result && !error && (
        <Feedback>Buscando coincidencias…</Feedback>
      )}
      {error && <Feedback error>{error}</Feedback>}
      {result && !result.available && (
        <Feedback>
          Procesa de nuevo la foto para habilitar la comparación.
        </Feedback>
      )}
      {result?.available && result.items.length === 0 && (
        <Feedback>Sin coincidencias visuales.</Feedback>
      )}
      {!!result?.items.length && (
        <ul>
          {result.items.map((item) => (
            <li key={item.id}>
              <Link to={`/library/${item.id}`}>
                {item.title ?? item.originalName}
              </Link>
              {item.possibleBurst && ' · Posible ráfaga'}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
