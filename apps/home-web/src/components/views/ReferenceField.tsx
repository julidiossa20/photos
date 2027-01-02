import type { DocumentPage, MediaCursor } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Feedback } from '@photos/ui/Feedback';
import { FieldHelp } from '@photos/ui/FieldHelp';
import { SearchField } from '@photos/ui/SearchField';
import { useEffect, useState } from 'react';
import { api, message } from '../../client';

import type { Field } from './recordFields';
export function LinkField({
  spec,
  current,
}: {
  spec: Field;
  current: unknown;
}) {
  const [results, setResults] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [position, setPosition] = useState<number | MediaCursor | null>(null);
  const [next, setNext] = useState<number | MediaCursor | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: A new search resets accumulated pages.
  useEffect(() => {
    setResults([]);
    setPosition(null);
    setNext(null);
  }, [query, spec.reference]);
  useEffect(() => {
    const request = new AbortController();
    const timer = setTimeout(() => {
      const work =
        spec.reference === 'documents'
          ? api
              .documents<DocumentPage>(
                `?${new URLSearchParams({
                  ...(query ? { q: query } : {}),
                  ...(typeof position === 'number'
                    ? { offset: String(position) }
                    : {}),
                })}`,
                {},
                request.signal,
              )
              .then(({ items, nextOffset }) => {
                if (!request.signal.aborted) setNext(nextOffset);
                return items.map(({ id, name }) => ({ id, name }));
              })
          : api
              .listMedia(
                position && typeof position !== 'number' ? position : undefined,
                request.signal,
                'library',
                undefined,
                { kind: 'photo', ...(query ? { q: query } : {}) },
              )
              .then(({ items, nextCursor }) => {
                if (!request.signal.aborted) setNext(nextCursor);
                return items.map(({ id, title, originalName }) => ({
                  id,
                  name: title ?? originalName ?? 'Imagen',
                }));
              });
      void work.then(
        (values) => {
          if (!request.signal.aborted) {
            setResults((previous) =>
              position !== null ? [...previous, ...values] : values,
            );
            setError('');
          }
        },
        (failure) => {
          if (!request.signal.aborted) setError(message(failure));
        },
      );
    }, 220);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [query, spec.reference, position]);
  return (
    <div className="home-fields">
      <FieldHelp
        label={spec.label}
        text={
          spec.reference === 'documents'
            ? 'Busca por nombre y selecciona un archivo guardado en Documents. Las personas que puedan abrirlo seguirán dependiendo de los permisos de esa carpeta.'
            : 'Busca una foto ya guardada en Photos y selecciónala en la lista inferior. La receta guarda el vínculo. Para una foto del plato puedes subirla directamente a Home.'
        }
      />
      <SearchField
        name={`search-${spec.key}`}
        label={
          spec.reference === 'documents'
            ? 'Buscar documentos'
            : 'Buscar imágenes'
        }
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.preventDefault();
        }}
      />
      <label>
        {spec.label}
        <select name={spec.key} defaultValue="">
          <option value="">
            {current ? 'Mantener vínculo' : 'Sin vínculo'}
          </option>
          {Boolean(current) && <option value="clear">Quitar vínculo</option>}
          {results.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {error && <Feedback error>{error}</Feedback>}
      {next !== null && next !== position && (
        <Button
          type="button"
          variant="subtle"
          onClick={() => setPosition(next)}
        >
          Mostrar más resultados
        </Button>
      )}
    </div>
  );
}
