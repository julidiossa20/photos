import { Button } from '../../core/Button';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../../../services/api';
import { Panel } from '../../core/Panel';
import { MediaImage } from './MediaImage';
import styles from './Suggestions.module.css';

type Candidate = Awaited<ReturnType<typeof api.suggestions>>[number];

function Origins({ id }: { id: string }) {
  const [origin, setOrigin] =
    useState<Awaited<ReturnType<typeof api.mediaOrigin>>>();
  const [error, setError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    void api.mediaOrigin(id, request.signal).then(setOrigin, (failure) => {
      if (!request.signal.aborted) setError(errorMessage(failure));
    });
    return () => request.abort();
  }, [id]);
  if (error) return <p role="alert">{error}</p>;
  if (!origin) return <p>Consultando orígenes…</p>;
  return (
    <ul>
      {origin.sources.map((source) => (
        <li key={source.id}>
          {[
            source.originalName,
            source.relativePath,
            source.importedAt,
            source.method,
          ]
            .filter(Boolean)
            .join(' · ')}
        </li>
      ))}
    </ul>
  );
}

function Recommendation({
  left,
  right,
}: {
  left: Candidate;
  right: Candidate;
}) {
  const score = (item: Candidate) =>
    Math.log2(1 + (item.pixels ?? 0) / 1000000) +
    Math.log2(1 + (item.focus ?? 0) / 100) +
    (item.exposure ?? 0) +
    (item.taken ? 0.25 : 0);
  const best = score(left) >= score(right) ? left : right;
  if (score(left) === score(right)) return <p>Calidad estimada similar.</p>;
  const reasons = [];
  const other = best === left ? right : left;
  if (best.taken && !other.taken) reasons.push('conservar la fecha de captura');
  if ((best.pixels ?? 0) > (other.pixels ?? 0))
    reasons.push('mayor resolución');
  if (best.focus !== null && other.focus !== null && best.focus > other.focus)
    reasons.push('más nitidez estimada');
  if (
    best.exposure !== null &&
    other.exposure !== null &&
    best.exposure > other.exposure
  )
    reasons.push('menos zonas oscuras o saturadas');
  if (!reasons.length) return null;
  return (
    <p>
      <strong>Recomendada · Foto {best === left ? 1 : 2}</strong> por{' '}
      {reasons.join(' y ')}. Tú decides qué conservar.
    </p>
  );
}

function Decision({
  item,
  other,
  onDone,
}: {
  item: Candidate;
  other: Candidate | undefined;
  onDone: (removed?: string) => void;
}) {
  const [chosen, setChosen] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function decide(trash: boolean) {
    if (
      trash &&
      (!chosen ||
        !window.confirm(
          `Se enviará 1 archivo a la papelera (foto ${chosen === item.id ? 1 : 2}). Dejará de verse en los álbumes, las carpetas y las presentaciones que lo incluyen. También perderán acceso las personas con quienes lo compartes. Podrás restaurarlo desde Papelera.`,
        ))
    )
      return;
    setBusy(true);
    try {
      if (trash && chosen) await api.editMedia(chosen, { trashed: true });
      else await api.reviewSuggestion(item.id, other?.id ?? item.id);
      onDone(trash ? chosen : undefined);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={styles.decision}>
      {other && <Recommendation left={item} right={other} />}
      {error && <p role="alert">{error}</p>}
      <fieldset disabled={busy}>
        <legend>Selecciona manualmente para enviar a la papelera</legend>
        {(other ? [item, other] : [item]).map((row, number) => (
          <label key={row.id}>
            <input
              type="checkbox"
              checked={chosen === row.id}
              onChange={() => setChosen(chosen === row.id ? undefined : row.id)}
            />
            Foto {number + 1} · {row.name}
          </label>
        ))}
        <Button
          variant="secondary"
          disabled={Boolean(chosen)}
          onClick={() => void decide(false)}
        >
          {other
            ? 'Conservar ambas y marcar como revisado'
            : 'Descartar sugerencia'}
        </Button>
        <Button disabled={!chosen} onClick={() => void decide(true)}>
          Enviar a la papelera…
        </Button>
      </fieldset>
    </div>
  );
}

function Preview({ row, number }: { row: Candidate; number: number }) {
  const { id } = row;
  return (
    <Link to={`/library/${id}`}>
      <strong>
        Foto {number} · {row.name}
      </strong>
      <MediaImage
        id={id}
        kind="preview"
        alt="Ampliar y ver los datos del archivo"
        lazy
      />
      <span>
        {[
          row.taken?.slice(0, 10),
          row.width && row.height ? `${row.width} × ${row.height}` : null,
          `${new Intl.NumberFormat('es', { maximumFractionDigits: 2 }).format(row.bytes / 1024)} KiB`,
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </Link>
  );
}

function unit(title: string, count: number) {
  if (['Ráfagas', 'Versiones', 'Fotografías similares'].includes(title))
    return count === 1 ? 'par' : 'pares';
  if (title === 'Duplicados exactos')
    return count === 1 ? 'archivo' : 'archivos';
  return count === 1 ? 'foto' : 'fotos';
}

export function Suggestions() {
  const [history, setHistory] = useState<(string | undefined)[]>([]);
  const [after, setAfter] = useState<string>();
  const [next, setNext] = useState<string>();
  const [items, setItems] = useState<Candidate[]>();
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('');
  const [position, setPosition] = useState(0);
  const [details, setDetails] = useState('');
  useEffect(() => {
    const request = new AbortController();
    setItems(undefined);
    setPosition(0);
    setError('');
    void api.suggestions(request.signal, after).then(
      (rows) => {
        if (!request.signal.aborted) {
          setNext(rows.length === 200 ? rows.at(-1)?.id : undefined);
          setItems(rows);
        }
      },
      (failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => request.abort();
  }, [after]);
  const photos = items?.filter((item) => item.photo) ?? [];
  const measured = photos.filter((item) => item.focus !== null).length;
  const delayed = photos.filter((item) => item.postponed).length;
  const pairs = (items ?? []).flatMap((item) =>
    item.matches.map((match) => ({ item, other: match.id, ...match })),
  );
  const singles = (rows: Candidate[]) =>
    rows.filter((item) => !item.reviewed).map((item) => ({ item, other: '' }));
  const categories = [
    {
      title: 'Fotografías borrosas',
      hint: 'Poco detalle en la miniatura. Puede ser intencional.',
      rows: singles(items?.filter((row) => row.blurry) ?? []),
    },
    {
      title: 'Duplicados exactos',
      hint: 'Varios orígenes de un mismo archivo almacenado.',
      rows: singles(items?.filter((row) => row.total > 1) ?? []),
    },
    {
      title: 'Fotografías similares',
      hint: 'Pares con aspecto parecido.',
      rows: pairs,
    },
    {
      title: 'Ráfagas',
      hint: 'Pares similares tomados con hasta cinco segundos de diferencia.',
      rows: pairs.filter((pair) => pair.burst),
    },
    {
      title: 'Versiones',
      hint: 'Pares muy parecidos con dimensiones distintas.',
      rows: pairs.filter((pair) => pair.version),
    },
    {
      title: 'Capturas de pantalla',
      hint: 'Nombre o formato típico de pantalla.',
      rows: singles(items?.filter((row) => row.screenshot) ?? []),
    },
    {
      title: 'Posibles memes',
      hint: 'Experimental. Se basa en el nombre del archivo.',
      rows: singles(items?.filter((row) => row.meme) ?? []),
    },
  ];
  const current = categories.find((category) => category.title === selected);
  return (
    <Panel>
      <h2>Depurar tu biblioteca</h2>
      <p>
        Estas sugerencias corresponden a los {items?.length ?? 0} archivos de
        esta página. Nada se elimina automáticamente.
      </p>
      {error && <p role="alert">{error}</p>}
      {items && (
        <>
          {photos.length > 0 && (
            <details className={styles.analysis}>
              <summary>
                Calidad analizada · {measured} de {photos.length} fotos en esta
                página
              </summary>
              <progress
                aria-label="Fotos analizadas"
                value={measured}
                max={photos.length}
              />
              <p>
                El análisis continúa en segundo plano cuando el procesador está
                libre.{' '}
                {delayed > 0 &&
                  `${delayed} fotos están pendientes de reintento.`}
              </p>
            </details>
          )}
          <div className={styles.grid}>
            {categories.map(({ title, hint, rows }) => (
              <button
                type="button"
                key={title}
                aria-pressed={selected === title}
                onClick={() => {
                  setSelected(selected === title ? '' : title);
                  setPosition(0);
                }}
              >
                <strong>{title}</strong>
                <b>
                  {rows.length} {unit(title, rows.length)}
                </b>
                <span>{hint}</span>
              </button>
            ))}
          </div>
          {current && (
            <section>
              <h3>{current.title}</h3>
              {!current.rows.length && <p>Sin sugerencias en esta página.</p>}
              {current.rows.length > 0 && (
                <div className={styles.controls}>
                  <Button
                    variant="secondary"
                    disabled={!position}
                    onClick={() => setPosition(position - 1)}
                  >
                    Anterior
                  </Button>
                  <span>
                    {position + 1} de {current.rows.length}
                  </span>
                  <Button
                    variant="secondary"
                    disabled={position + 1 >= current.rows.length}
                    onClick={() => setPosition(position + 1)}
                  >
                    Omitir
                  </Button>
                </div>
              )}
              {current.rows
                .slice(position, position + 1)
                .map(({ item, other }) => (
                  <article className={styles.pair} key={item.id + other}>
                    <Preview row={item} number={1} />
                    {items
                      .filter((candidate) => candidate.id === other)
                      .map((row) => (
                        <Preview key={row.id} row={row} number={2} />
                      ))}
                    {item.total > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDetails(details === item.id ? '' : item.id)
                        }
                      >
                        {item.total} orígenes
                      </button>
                    )}
                    {details === item.id && <Origins id={item.id} />}
                    <Decision
                      item={item}
                      other={items.find((row) => row.id === other)}
                      onDone={(removed) => {
                        setPosition(
                          Math.min(
                            position,
                            Math.max(0, current.rows.length - 2),
                          ),
                        );
                        setItems((previous) =>
                          previous
                            ?.filter((row) => row.id !== removed)
                            .map((row) => ({
                              ...row,
                              reviewed:
                                row.reviewed || (!other && row.id === item.id),
                              matches: row.matches.filter(
                                (match) =>
                                  match.id !== removed &&
                                  !(row.id === item.id && match.id === other),
                              ),
                            })),
                        );
                      }}
                    />
                  </article>
                ))}
            </section>
          )}
          {after && (
            <button
              type="button"
              onClick={() => {
                setAfter(history.at(-1));
                setHistory(history.slice(0, -1));
              }}
            >
              Página anterior
            </button>
          )}
          {next && (
            <button
              type="button"
              onClick={() => {
                setHistory([...history, after]);
                setAfter(next);
              }}
            >
              Siguientes archivos
            </button>
          )}
        </>
      )}
    </Panel>
  );
}
