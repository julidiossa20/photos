import type { MediaTag } from '@photos/shared';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import {
  recentDestinations,
  useDestinationAccount,
} from './recentDestinations';

export function TagPicker({
  selected,
  onChange,
}: {
  selected: MediaTag[];
  onChange(tags: MediaTag[]): void;
}) {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<MediaTag[]>([]);
  const [offset, setOffset] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [limit, setLimit] = useState(1);
  const account = useDestinationAccount();
  const [recents, setRecents] = useState<MediaTag[]>([]);
  useEffect(() => {
    const request = new AbortController();
    void Promise.allSettled(
      recentDestinations(account, 'tags').map(async ({ id, name }) => {
        const { items } = await api.listTags(name, 0, request.signal);
        return items.find((item) => item.id === id);
      }),
    ).then((results) => {
      if (!request.signal.aborted)
        setRecents(
          results.flatMap((result) =>
            result.status === 'fulfilled' && result.value ? [result.value] : [],
          ),
        );
    });
    return () => request.abort();
  }, [account]);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setPending(true);
      setError('');
      try {
        const tags = new Map<string, MediaTag>();
        let next: number | null = 0;
        for (let page = 0; page < limit && next !== null; page += 1) {
          const result = await api.listTags(query, next, controller.signal);
          for (const tag of result.items) tags.set(tag.id, tag);
          next = result.nextOffset;
        }
        if (!controller.signal.aborted) {
          setItems(Array.from(tags.values()));
          setOffset(next);
        }
      } catch (failure) {
        if (!controller.signal.aborted) setError(errorMessage(failure));
      } finally {
        if (!controller.signal.aborted) setPending(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [query, limit]);

  const shown = [
    ...selected,
    ...items.filter((tag) => !selected.some(({ id }) => id === tag.id)),
  ];
  return (
    <fieldset>
      <legend>Seleccionar etiquetas</legend>
      <label>
        Buscar etiquetas
        <input
          value={query}
          maxLength={80}
          onChange={(event) => {
            setQuery(event.target.value);
            setLimit(1);
          }}
        />
      </label>
      {pending && <p role="status">Buscando etiquetas…</p>}
      {error && <Feedback error>{error}</Feedback>}
      {!query && recents.length > 0 && (
        <div>
          <strong>Etiquetas recientes</strong>
          {recents.map((tag) => {
            const checked = selected.some(({ id }) => id === tag.id);
            return (
              <Button
                key={tag.id}
                type="button"
                variant="secondary"
                aria-pressed={checked}
                disabled={!checked && selected.length >= 50}
                onClick={() =>
                  onChange(
                    checked
                      ? selected.filter(({ id }) => id !== tag.id)
                      : [...selected, tag],
                  )
                }
              >
                {tag.name}
              </Button>
            );
          })}
        </div>
      )}
      {!pending && !shown.length && (
        <p>No hay etiquetas que mostrar. Puedes crearlas en Etiquetas.</p>
      )}
      {shown.map((tag) => {
        const checked = selected.some(({ id }) => id === tag.id);
        return (
          <label key={tag.id}>
            <span>
              <input
                type="checkbox"
                checked={checked}
                disabled={!checked && selected.length >= 50}
                onChange={() =>
                  onChange(
                    checked
                      ? selected.filter(({ id }) => id !== tag.id)
                      : [...selected, tag],
                  )
                }
              />{' '}
              {tag.name}
            </span>
          </label>
        );
      })}
      {offset !== null && (
        <Button
          type="button"
          disabled={pending}
          variant="secondary"
          onClick={() => setLimit(limit + 1)}
        >
          Ver más etiquetas
        </Button>
      )}
    </fieldset>
  );
}
