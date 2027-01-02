import { EmptyState } from '@photos/ui/EmptyState';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Panel } from '../../core/Panel';
import { Button } from '../../core/Button';
import { Comparison } from './SuggestionComparison';
import styles from './Suggestions.module.css';
const categories = [
  {
    title: 'Fotografías borrosas',
    hint: 'Poco detalle en la miniatura. Puede ser intencional.',
    key: 'blurry',
  },
  {
    title: 'Duplicados exactos',
    hint: 'Varios orígenes de un mismo archivo almacenado.',
    key: 'duplicate',
  },
  {
    title: 'Fotografías similares',
    hint: 'Grupos con aspecto parecido.',
    key: 'similar',
  },
  {
    title: 'Ráfagas',
    hint: 'Grupos similares tomados con hasta cinco segundos de diferencia.',
    key: 'burst',
  },
  {
    title: 'Versiones',
    hint: 'Grupos muy parecidos con dimensiones distintas.',
    key: 'version',
  },
  {
    title: 'Capturas de pantalla',
    hint: 'Nombre o formato típico de pantalla.',
    key: 'screenshot',
  },
  {
    title: 'Posibles memes',
    hint: 'Experimental. Se basa en el nombre del archivo.',
    key: 'meme',
  },
];
export function Suggestions() {
  const [after, setAfter] = useState(0);
  const [selected, setSelected] = useState('');
  const [result, setResult] =
    useState<Awaited<ReturnType<typeof api.suggestions>>>();
  const [position, setPosition] = useState(0);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const reload = () => setRevision((value) => value + 1);
  useEffect(() => {
    const request = new AbortController();

    const offset = after;
    if (revision > 0) setError('');
    void api.suggestions(request.signal, selected || 'similar', offset).then(
      (data) => {
        if (request.signal.aborted) return;
        setResult(data);
        if (!data.groups.length && offset) setAfter(Math.max(0, offset - 10));
        else
          setPosition((value) =>
            Math.min(value, Math.max(0, data.groups.length - 1)),
          );
      },
      (failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => request.abort();
  }, [selected, after, revision]);
  useEffect(() => {
    if (!result || result.measured === result.photos) return;
    const timer = setTimeout(() => setRevision((n) => n + 1), 12000);
    return () => clearTimeout(timer);
  }, [result]);
  const current = categories.find((item) => item.key === selected);
  const count = result?.counts[selected] ?? 0;
  const group = result?.groups[position];
  function move(index: number) {
    const offset = Math.floor(index / 10) * 10;
    if (offset !== after) {
      setResult(undefined);
      setAfter(offset);
    }
    setPosition(index - offset);
  }
  return (
    <Panel>
      <h2>Depurar tu biblioteca</h2>
      <p>Revisa las sugerencias a tu ritmo. Nada se elimina automáticamente.</p>
      {error && <p role="alert">{error}</p>}
      {error && <Button onClick={reload}>Reintentar</Button>}
      {result && (
        <>
          <details className={styles.analysis}>
            <summary>
              Analizadas · {result.measured} de {result.photos} fotos
            </summary>
            <progress value={result.measured} max={result.photos || 1} />
            <p>{result.delayed} pendientes de reintento.</p>
          </details>
          <div className={styles.grid}>
            {categories.map(({ key, title, hint }) => (
              <button
                type="button"
                key={key}
                aria-pressed={selected === key}
                onClick={() => {
                  setSelected(selected === key ? '' : key);
                  setAfter(0);
                  setPosition(0);
                  setResult(undefined);
                }}
              >
                <strong>{title}</strong>
                <b>
                  {result.counts[key]}{' '}
                  {['similar', 'burst', 'version'].includes(key)
                    ? 'grupos'
                    : 'archivos'}
                </b>
                <span>{hint}</span>
              </button>
            ))}
          </div>
          {current && (
            <section>
              <h3>{current.title}</h3>
              {!count && <EmptyState title="Sin sugerencias pendientes." />}
              {group && (
                <>
                  <div className={styles.controls}>
                    <Button
                      variant="secondary"
                      disabled={after + position === 0}
                      onClick={() => move(after + position - 1)}
                    >
                      Anterior
                    </Button>
                    <span>
                      {after + position + 1} de {count}
                    </span>
                    <Button
                      variant="secondary"
                      onClick={() => move((after + position + 1) % count)}
                    >
                      Omitir
                    </Button>
                  </div>
                  <Comparison
                    key={group.signature}
                    signature={group.signature}
                    members={group.members}
                    category={selected}
                    onDone={() => {
                      setResult(undefined);
                      setPosition(0);
                      setRevision((previous) => previous + 1);
                    }}
                  />
                </>
              )}
            </section>
          )}
        </>
      )}
    </Panel>
  );
}
