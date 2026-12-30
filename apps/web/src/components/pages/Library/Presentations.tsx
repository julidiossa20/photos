import {
  type Presentation,
  presentationSchema,
  type MediaItem,
  type MediaCursor,
} from '@photos/shared';
import { useEffect, useState } from 'react';
import { api, canManageLibrary, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { PageHeading } from '../../core/PageHeading';
import { Feedback } from '../../core/Feedback';
import { MediaImage } from './MediaImage';
import { Memories } from './Memories';
import { HelpLink } from '../Help/HelpLink';
import styles from './Presentations.module.css';

function createShow(normal: boolean): Presentation {
  const now = new Date();
  const local = new Date(now.valueOf() - now.getTimezoneOffset() * 60000);
  const start = local.toISOString().slice(0, 16);
  return {
    id: crypto.randomUUID(),
    normal,
    name: normal ? 'Nuestros recuerdos' : 'Nueva presentación',
    description: '',
    enabled: normal,
    schedule: 'once',
    start,
    end: new Date(local.valueOf() + 86400000).toISOString().slice(0, 16),
    zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    priority: 0,
    seconds: 6,
    transition: 'fade',
    count: 12,
    order: 'recent',
    criterion: 'all',
    year: now.getFullYear(),
    from: start.slice(0, 10),
    to: start.slice(0, 10),
    collection: null,
    approved: [],
  };
}

function Selection({
  config,
  change,
}: {
  config: Presentation;
  change: (approved: string[]) => void;
}) {
  const [tab, setTab] = useState('Seleccionadas');
  const [query, setQuery] = useState('');
  const [photos, setPhotos] = useState<MediaItem[]>([]);
  const [cursor, setCursor] = useState<MediaCursor | null>();
  const [proposed, setProposed] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(false);
  const { approved } = config;
  const [hidden, setHidden] = useState<string[]>([]);
  const [searched, setSearched] = useState(false);
  useEffect(() => {
    if (config.normal) return;
    const request = new AbortController();
    const timer = setTimeout(() => {
      void api
        .listMedia(
          undefined,
          request.signal,
          'library',
          undefined,
          query.trim() ? { q: query.trim() } : {},
        )
        .then(
          (page) => {
            if (request.signal.aborted) return;
            setPhotos(page.items);
            setCursor(page.nextCursor);
          },
          (failure) => {
            if (!request.signal.aborted) setError(errorMessage(failure));
          },
        );
    }, 250);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [query, config.normal]);
  function shift(index: number, delta: number) {
    const next = approved.slice();
    next.splice(index, 1);
    next.splice(index + delta, 0, approved[index] as string);
    change(next);
  }
  const draft = presentationSchema.safeParse({ ...config, enabled: false });
  return (
    <>
      <Button
        type="button"
        disabled={!draft.success}
        onClick={async () => {
          if (!draft.success) return;
          try {
            setProposed(
              await api.candidates(draft.data, new AbortController().signal),
            );
            setSearched(true);
            setTab('Sugeridas');
            setHidden([]);
          } catch (failure) {
            setError(errorMessage(failure));
          }
        }}
      >
        Buscar sugeridas
      </Button>
      {searched && !proposed.length && (
        <p role="status">No se encontraron fotos para este criterio.</p>
      )}
      {error && <Feedback error>{error}</Feedback>}
      {!config.normal && (
        <nav aria-label="Selección de fotos" className={styles.tabs}>
          {['Seleccionadas', 'Sugeridas', 'Biblioteca'].map((title) => (
            <button
              type="button"
              key={title}
              aria-pressed={tab === title}
              onClick={() => setTab(title)}
            >
              {title}
              {title === 'Seleccionadas' ? ` (${approved.length})` : ''}
            </button>
          ))}
        </nav>
      )}
      {!config.normal && tab === 'Seleccionadas' && (
        <>
          <h3>Seleccionadas ({approved.length})</h3>
          <p>
            Solo se publican las fotos que añadas aquí. Puedes incluir hasta
            200.
          </p>
          <div className={styles.photos}>
            {approved.map((id, index) => (
              <div key={id}>
                <MediaImage
                  id={id}
                  kind="thumbnail"
                  alt={`Foto ${index + 1}`}
                  lazy
                />
                <button
                  type="button"
                  aria-label="Mover antes"
                  disabled={index === 0}
                  onClick={() => shift(index, -1)}
                >
                  ←
                </button>
                <button
                  type="button"
                  aria-label="Mover después"
                  disabled={index === approved.length - 1}
                  onClick={() => shift(index, 1)}
                >
                  →
                </button>
                <button
                  type="button"
                  onClick={() =>
                    change(approved.filter((value) => value !== id))
                  }
                >
                  Quitar
                </button>
              </div>
            ))}
          </div>
        </>
      )}
      {!config.normal && tab === 'Biblioteca' && (
        <>
          {' '}
          <label>
            Buscar en la biblioteca
            <input
              type="search"
              maxLength={120}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
        </>
      )}
      {(
        [
          ['Sugeridas', proposed.filter((id) => !hidden.includes(id))],
          [
            'Biblioteca',
            config.normal
              ? []
              : photos
                  .filter(
                    (photo) =>
                      photo.kind === 'photo' &&
                      photo.processingStatus === 'ready',
                  )
                  .map((photo) => photo.id),
          ],
        ] as const
      ).map(
        ([label, ids]) =>
          (config.normal || tab === label) &&
          ids.length > 0 && (
            <section key={label}>
              <h3>
                {label} ({ids.length})
              </h3>
              <div className={styles.photos}>
                {ids.map((id) => (
                  <div key={id}>
                    <button
                      type="button"
                      disabled={
                        config.normal ||
                        approved.includes(id) ||
                        approved.length >= 200
                      }
                      onClick={() => change([...approved, id])}
                    >
                      <MediaImage
                        id={id}
                        kind="thumbnail"
                        alt={
                          photos.find((photo) => photo.id === id)
                            ?.originalName ?? 'Foto sugerida'
                        }
                        lazy
                      />
                      {config.normal
                        ? 'Vista previa'
                        : approved.includes(id)
                          ? 'Seleccionada'
                          : 'Añadir'}
                    </button>
                    {!config.normal &&
                      label === 'Sugeridas' &&
                      !approved.includes(id) && (
                        <button
                          type="button"
                          onClick={() => setHidden([...hidden, id])}
                        >
                          Excluir
                        </button>
                      )}
                  </div>
                ))}
              </div>
            </section>
          ),
      )}
      {!config.normal && tab === 'Biblioteca' && cursor && (
        <Button
          type="button"
          onClick={async () => {
            try {
              const page = await api.listMedia(
                cursor,
                undefined,
                'library',
                undefined,
                query.trim() ? { q: query.trim() } : {},
              );
              setPhotos([...photos, ...page.items]);
              setCursor(page.nextCursor);
            } catch (failure) {
              setError(errorMessage(failure));
            }
          }}
        >
          Más archivos
        </Button>
      )}
      <Button
        type="button"
        disabled={!(config.normal ? proposed : approved).length}
        onClick={() => setPreview(!preview)}
      >
        {preview ? 'Cerrar vista previa' : 'Vista previa'}
      </Button>
      {preview && (
        <Memories
          preview={{
            ids: config.normal ? proposed : approved,
            name: config.name,
            autoplay: config.autoplay,
            seconds: config.seconds,
            transition: config.transition,
          }}
        />
      )}
    </>
  );
}

const criteria = {
  all: 'Todas',
  month: 'Mes actual de este año',
  anniversary: 'Mismo mes de todos los años',
  today: 'Mismo día y mes de todos los años',
  years: 'Años anteriores',
  year: 'Año concreto',
  range: 'Intervalo de fechas',
  album: 'Álbum',
  folder: 'Carpeta',
  favorites: 'Favoritas de cada persona',
  random: 'Aleatoria',
};

function Editor({
  initial,
  reload,
}: {
  initial: Presentation;
  reload: (id?: string) => void;
}) {
  const [config, setConfig] = useState(initial);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [collections, setCollections] = useState<
    { id: string; name: string }[]
  >([]);
  const [filter, setFilter] = useState('');
  useEffect(() => {
    const kind = config.criterion;
    if (kind !== 'folder' && kind !== 'album') return;
    const request = new AbortController();
    void api.listOrganization({ kind, q: filter }, request.signal).then(
      (result) => {
        if (!request.signal.aborted) setCollections(result.items);
      },
      (failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => request.abort();
  }, [config.criterion, filter]);
  function update(patch: Partial<Presentation>) {
    setConfirmed(false);
    setConfig({ ...config, ...patch });
  }
  async function save(remove = false) {
    if (
      remove &&
      !window.confirm('¿Eliminar esta presentación? Se conservarán las fotos.')
    )
      return;
    const parsed = presentationSchema.safeParse(config);
    if (!remove && !parsed.success) {
      const messages: Record<string, string> = {
        name: 'Escribe un nombre de 1 a 100 caracteres.',
        zone: 'Indica una zona horaria válida, por ejemplo America/Bogota.',
        seconds: 'Elige entre 2 y 120 segundos por foto.',
        priority: 'Indica una prioridad entera de 0 a 100.',
        count: 'Elige entre 1 y 100 fotos.',
        start: 'Completa la fecha y hora de inicio.',
        end: 'Completa la fecha y hora de fin.',
        approved: 'Selecciona hasta 200 fotos distintas.',
      };
      const field = String(parsed.error.issues[0]?.path[0] ?? '');
      setError(
        messages[field] ??
          (config.enabled && !config.normal && !config.approved.length
            ? 'Añade al menos una foto antes de activar la presentación.'
            : ['album', 'folder'].includes(config.criterion) &&
                !config.collection
              ? 'Selecciona un álbum o una carpeta.'
              : config.criterion === 'range'
                ? 'Revisa el intervalo de captura. La fecha inicial debe ser anterior o igual a la final.'
                : 'Revisa la programación. El fin debe ser posterior al inicio y cada celebración anual debe tener una duración definida.'),
      );
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.savePresentation(remove ? initial : config, confirmed, remove);
      reload(remove ? undefined : config.id);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <fieldset disabled={busy}>
        <legend>
          {config.normal ? 'En días normales' : 'Presentación especial'}
        </legend>
        <label>
          Nombre
          <input
            required
            maxLength={100}
            value={config.name}
            onChange={(e) => update({ name: e.target.value })}
          />
        </label>
        <label>
          Descripción
          <textarea
            maxLength={400}
            value={config.description}
            onChange={(e) => update({ description: e.target.value })}
          />
        </label>
        <div className={styles.fields}>
          {!config.normal && (
            <>
              <label>
                Programación
                <select
                  value={config.schedule}
                  onChange={(e) =>
                    update({
                      schedule: e.target.value as Presentation['schedule'],
                    })
                  }
                >
                  <option value="now">Desde ahora hasta desactivar</option>
                  <option value="once">Una vez</option>
                  <option value="annual">Cada año</option>
                </select>
              </label>
              {config.schedule !== 'now' && (
                <>
                  <label>
                    Inicio
                    <input
                      type="datetime-local"
                      value={config.start}
                      onChange={(e) => update({ start: e.target.value })}
                    />
                  </label>
                  <label>
                    Fin
                    <input
                      type="datetime-local"
                      value={config.end}
                      onChange={(e) => update({ end: e.target.value })}
                    />
                  </label>
                </>
              )}
              <label>
                Prioridad (gana la mayor)
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={config.priority}
                  onChange={(e) => update({ priority: e.target.valueAsNumber })}
                />
              </label>
            </>
          )}
          <label>
            Zona horaria
            <input
              list="zones"
              value={config.zone}
              onChange={(e) => update({ zone: e.target.value })}
            />
            <datalist id="zones">
              {Intl.supportedValuesOf('timeZone').map((zone) => (
                <option key={zone}>{zone}</option>
              ))}
            </datalist>
          </label>
          <label>
            <input
              type="checkbox"
              checked={config.autoplay ?? true}
              onChange={(event) => update({ autoplay: event.target.checked })}
            />
            Iniciar automáticamente
          </label>
          <label>
            Segundos por foto
            <input
              type="number"
              min={2}
              max={120}
              value={config.seconds}
              onChange={(e) => update({ seconds: e.target.valueAsNumber })}
            />
          </label>
          <label>
            Transición
            <select
              value={config.transition}
              onChange={(e) =>
                update({
                  transition: e.target.value as Presentation['transition'],
                })
              }
            >
              <option value="fade">Fundido</option>
              <option value="none">Directa</option>
            </select>
          </label>
          <label>
            Criterio de selección
            <select
              value={config.criterion}
              onChange={(e) =>
                update({
                  criterion: e.target.value as Presentation['criterion'],
                  collection: null,
                })
              }
            >
              {Object.entries(criteria).map(([key, title]) => (
                <option key={key} value={key}>
                  {title}
                </option>
              ))}
            </select>
          </label>
          {config.criterion === 'today' &&
            (config.normal ? (
              <p>Se usa el día de hoy en la zona elegida.</p>
            ) : (
              <label>
                Día de referencia (se ignora el año)
                <input
                  type="date"
                  value={config.from}
                  onChange={(event) => update({ from: event.target.value })}
                />
              </label>
            ))}
          {config.criterion === 'year' && (
            <label>
              Año
              <input
                type="number"
                min={1}
                max={9999}
                value={config.year}
                onChange={(e) => update({ year: e.target.valueAsNumber })}
              />
            </label>
          )}
          {config.criterion === 'range' && (
            <>
              <label>
                Desde
                <input
                  type="date"
                  value={config.from}
                  onChange={(e) => update({ from: e.target.value })}
                />
              </label>
              <label>
                Hasta
                <input
                  type="date"
                  value={config.to}
                  onChange={(e) => update({ to: e.target.value })}
                />
              </label>
            </>
          )}
          {['folder', 'album'].includes(config.criterion) && (
            <>
              <label>
                Buscar por nombre
                <input
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
              </label>
              <label>
                {criteria[config.criterion]}
                <select
                  value={config.collection ?? ''}
                  onChange={(e) =>
                    update({ collection: e.target.value || null })
                  }
                >
                  <option value="">Elige una opción</option>
                  {collections.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          <label>
            Cantidad de sugerencias
            <input
              type="number"
              min={1}
              max={100}
              value={config.count}
              onChange={(e) => update({ count: e.target.valueAsNumber })}
            />
          </label>
          <label>
            Orden
            <select
              value={config.order}
              onChange={(e) =>
                update({ order: e.target.value as Presentation['order'] })
              }
            >
              <option value="recent">Más recientes</option>
              <option value="oldest">Más antiguas</option>
              <option value="random">Aleatorio</option>
            </select>
          </label>
        </div>
        <Selection
          key={[
            config.criterion,
            config.year,
            config.from,
            config.to,
            config.collection,
            config.order,
            config.count,
            config.zone,
          ].join(':')}
          config={config}
          change={(approved) => update({ approved })}
        />
        <label>
          <input
            type="checkbox"
            checked={config.enabled}
            onChange={(e) => update({ enabled: e.target.checked })}
          />
          Activar presentación
        </label>
        {!config.normal && config.enabled && (
          <label className={styles.notice}>
            <input
              type="checkbox"
              required
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            Las fotografías seleccionadas serán visibles para todos los usuarios
            de Photos durante esta presentación, aunque no tengan acceso a sus
            carpetas originales.
          </label>
        )}
        {error && <Feedback error>{error}</Feedback>}
        <footer>
          <Button type="submit">
            {config.enabled ? 'Guardar programación' : 'Guardar desactivada'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void save(true)}
          >
            Eliminar presentación
          </Button>
        </footer>
      </fieldset>
    </form>
  );
}

export function Presentations() {
  const [list, setList] = useState<Presentation[]>([]);
  const [draft, setDraft] = useState<Presentation>();
  const [error, setError] = useState('');

  const [refresh, setRefresh] = useState<{ target?: string | undefined }>({});
  useEffect(() => {
    const request = new AbortController();
    void api.presentations(request.signal).then(
      (result) => {
        if (request.signal.aborted) return;
        setList(result);
        setDraft(
          result.find((item) => item.id === refresh.target) ??
            result[0] ??
            createShow(true),
        );
      },
      (failure) => {
        if (!request.signal.aborted) setError(errorMessage(failure));
      },
    );
    return () => request.abort();
  }, [refresh]);
  useEffect(() => {
    if (!canManageLibrary()) return;
    const controller = new AbortController();
    const timer = setInterval(() => {
      if (document.hidden) return;
      void api.presentations(controller.signal).then(setList, () => undefined);
    }, 30000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, []);
  if (!canManageLibrary()) return null;
  return (
    <div className={styles.page}>
      <PageHeading
        title="Presentaciones"
        actions={
          <Button onClick={() => setDraft(createShow(false))}>
            ＋ Nueva presentación
          </Button>
        }
      />
      <div className={styles.intro}>
        <p>Elige qué recuerdos se muestran en la biblioteca.</p>
        <HelpLink article="organize" topic="Presentaciones" />
      </div>
      {error && <Feedback error>{error}</Feedback>}
      <div className={styles.layout}>
        <aside>
          <Button
            variant="secondary"
            onClick={() =>
              setDraft(list.find((item) => item.normal) ?? createShow(true))
            }
          >
            En días normales
          </Button>
          <h2>Especiales</h2>
          {list
            .filter((item) => !item.normal)
            .map((item) => (
              <button
                type="button"
                key={item.id}
                className={styles.showOption}
                aria-pressed={draft?.id === item.id}
                onClick={() => setDraft(item)}
              >
                {item.approved[0] && (
                  <MediaImage
                    id={item.approved[0]}
                    kind="thumbnail"
                    alt=""
                    lazy
                  />
                )}
                <strong>{item.name}</strong>
                {item.schedule !== 'now' && (
                  <small>
                    {item.schedule === 'annual' ? 'Cada año · ' : ''}
                    {item.start.replace('T', ' ')} –{' '}
                    {item.end.replace('T', ' ')} · {item.zone}
                  </small>
                )}
                <span>
                  {'state' in item ? String(item.state) : 'Guardada'} ·{' '}
                  {item.approved.length} fotos · Prioridad {item.priority}
                </span>
              </button>
            ))}
        </aside>
        {draft && (
          <Editor
            key={draft.id}
            initial={draft}
            reload={(id) => {
              setDraft(undefined);
              setRefresh({ target: id });
            }}
          />
        )}
      </div>
    </div>
  );
}
