import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';

type Option = { id: string; name: string };
const labels = {
  tag: {
    name: 'Etiqueta',
    any: 'Cualquier etiqueta',
    current: 'Etiqueta seleccionada',
  },
  inAlbum: {
    name: 'Incluido en el álbum',
    any: 'Cualquier álbum',
    current: 'Álbum seleccionado',
  },
};

export function SearchReferenceSelect({
  field,
  initial,
  active,
}: {
  field: keyof typeof labels;
  initial?: string;
  active: boolean;
}) {
  const [value, setValue] = useState(initial ?? '');
  const [items, setItems] = useState<Option[]>([]);
  const [offset, setOffset] = useState<number | null>(null);
  const [cursor, setCursor] = useState({ offset: 0 });
  const [error, setError] = useState('');
  const label = labels[field];

  useEffect(() => {
    if (!active) return;
    const request = new AbortController();
    const pending =
      field === 'tag'
        ? api.listTags('', cursor.offset, request.signal)
        : api
            .listSearchAlbums(cursor.offset, request.signal)
            .then((albums) => ({
              items: albums,
              nextOffset:
                albums.length === 200 && cursor.offset < 100_000
                  ? cursor.offset + 200
                  : null,
            }));
    void pending.then(
      (page) => {
        if (request.signal.aborted) return;
        setItems((previous) =>
          cursor.offset
            ? [
                ...new Map(
                  [...previous, ...page.items].map((item) => [item.id, item]),
                ).values(),
              ]
            : page.items,
        );
        setOffset(page.nextOffset);
      },
      (failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => request.abort();
  }, [active, field, cursor]);

  return (
    <div>
      <label>
        {label.name}
        <select
          name={field}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        >
          <option value="">{label.any}</option>
          {value && !items.some(({ id }) => id === value) && (
            <option value={value}>{label.current}</option>
          )}
          {items.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {error ? (
        <Feedback error>
          {error}
          <Button
            type="button"
            variant="subtle"
            onClick={() => {
              setError('');
              setCursor({ ...cursor });
            }}
          >
            Reintentar
          </Button>
        </Feedback>
      ) : (
        offset !== null && (
          <Button
            type="button"
            variant="subtle"
            disabled={offset === cursor.offset}
            onClick={() => setCursor({ offset })}
          >
            {field === 'tag' ? 'Cargar más etiquetas' : 'Cargar más álbumes'}
          </Button>
        )
      )}
    </div>
  );
}
