import type { DocumentDuplicate } from '@photos/shared';
import { Feedback } from '@photos/ui/Feedback';
import { StatusBadge } from '@photos/ui/StatusBadge';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, message } from '../../../api';
import { format, sizeLabel } from '../../../documentLabels';

/**
 * Suggestions only. Exact copies share the SHA-256 of their original; similar names may be
 * versions. Nothing is merged or deleted here: the person opens both and decides.
 */
export function DuplicateSuggestions({ id }: { id: string }) {
  const [items, setItems] = useState<DocumentDuplicate[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setItems(undefined);
    setError('');
    void api
      .documents<DocumentDuplicate[]>(
        `/${id}/duplicates`,
        {},
        controller.signal,
      )
      .then(
        (result) => {
          if (!controller.signal.aborted) setItems(result);
        },
        (failure) => {
          if (!controller.signal.aborted) setError(message(failure));
        },
      );
    return () => controller.abort();
  }, [id]);
  if (error) return <Feedback error>{error}</Feedback>;
  if (!items?.length) return null;
  return (
    <section className="documents-duplicates" aria-label="Posibles duplicados">
      <h3>Posibles duplicados</h3>
      <p>
        Compara antes de decidir. Nada se elimina ni se combina automáticamente.
      </p>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <StatusBadge tone={item.match === 'exact' ? 'warning' : 'info'}>
              {item.match === 'exact' ? 'Copia exacta' : 'Nombre parecido'}
            </StatusBadge>
            <Link to={`/view/${item.id}`} target="_blank" rel="noopener">
              {item.name}
            </Link>
            <small>
              {format(item)} · {sizeLabel(item.size)} ·{' '}
              {new Date(item.createdAt).toLocaleDateString('es')}
            </small>
          </li>
        ))}
      </ul>
    </section>
  );
}
