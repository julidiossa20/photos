import {
  type Presentation,
  type PresentationEntry,
  presentationConfig,
  presentationSchema,
} from '@photos/shared';
import { ActionBar } from '@photos/ui/ActionBar';
import { Card } from '@photos/ui/Card';
import { ConfirmDialog } from '@photos/ui/ConfirmDialog';
import { EmptyState } from '@photos/ui/EmptyState';
import { FormField, FormGrid } from '@photos/ui/FormField';
import { Switch } from '@photos/ui/Switch';
import { useFormErrors } from '@photos/ui/useFormErrors';
import { useEffect, useRef, useState } from 'react';
import { api, canManageLibrary, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { PageHeading } from '../../core/PageHeading';
import { HelpLink } from '../Help/HelpLink';
import { MediaImage } from './MediaImage';
import { Memories } from './Memories';
import styles from './Presentations.module.css';
import { PresentationWizard } from './PresentationWizard';
import { describeSchedule } from './presentationDraft';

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

/** Preview of the photos that the everyday presentation would suggest now. */
function Suggestions({ config }: { config: Presentation }) {
  const [proposed, setProposed] = useState<string[]>();
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(false);
  const draft = presentationSchema.safeParse({ ...config, enabled: false });
  return (
    <Card
      title="Fotos sugeridas"
      description="Comprueba qué fotos elegiría hoy este criterio."
      level={3}
      actions={
        <Button
          type="button"
          variant="secondary"
          disabled={!draft.success}
          onClick={async () => {
            if (!draft.success) return;
            setError('');
            try {
              setProposed(
                await api.candidates(draft.data, new AbortController().signal),
              );
            } catch (failure) {
              setError(errorMessage(failure));
            }
          }}
        >
          Buscar sugeridas
        </Button>
      }
    >
      {error && <Feedback error>{error}</Feedback>}
      {proposed && !proposed.length && (
        <p role="status" className={styles.muted}>
          No se encontraron fotos para este criterio.
        </p>
      )}
      {proposed && proposed.length > 0 && (
        <>
          <ul className={styles.photos} aria-label="Fotos sugeridas">
            {proposed.map((id, index) => (
              <li key={id}>
                <MediaImage
                  id={id}
                  kind="thumbnail"
                  alt={`Sugerencia ${index + 1}`}
                  lazy
                />
              </li>
            ))}
          </ul>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setPreview(!preview)}
          >
            {preview ? 'Cerrar vista previa' : 'Vista previa'}
          </Button>
          {preview && (
            <Memories
              preview={{
                ids: proposed,
                name: config.name,
                autoplay: config.autoplay,
                seconds: config.seconds,
                transition: config.transition,
              }}
            />
          )}
        </>
      )}
    </Card>
  );
}

/** Editor of the everyday presentation, chosen by criterion on each visit. */
function NormalEditor({
  initial,
  saved,
  reload,
}: {
  initial: Presentation;
  saved: boolean;
  reload: (id?: string) => void;
}) {
  const [config, setConfig] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const formErrors = useFormErrors();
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
    setConfig({ ...config, ...patch });
  }
  async function save() {
    const parsed = presentationSchema.safeParse(config);
    if (!parsed.success) {
      const messages: Record<string, string> = {
        name: 'Escribe un nombre de 1 a 100 caracteres.',
        zone: 'Indica una zona horaria válida, por ejemplo America/Bogota.',
        seconds: 'Elige entre 2 y 120 segundos por foto.',
        count: 'Elige entre 1 y 100 fotos.',
        year: 'Indica un año válido.',
        from: 'Indica una fecha inicial válida del intervalo de captura.',
        to: 'La fecha final del intervalo de captura debe ser igual o posterior a la inicial.',
        collection: 'Selecciona un álbum o una carpeta.',
      };
      const issues = parsed.error.issues.flatMap(({ path }) => {
        const field = String(path[0] ?? '');
        const message = messages[field];
        return message ? [{ path: [field], message }] : [];
      });
      setError(
        issues.length === parsed.error.issues.length
          ? formErrors.showIssues(formRef.current, issues)
          : 'No se pudo preparar la configuración. Recarga la página y vuelve a intentarlo.',
      );
      return;
    }
    setBusy(true);
    setError('');
    formErrors.clear();
    try {
      await api.savePresentation(parsed.data, false);
      reload(config.id);
    } catch (failure) {
      setError(
        formErrors.show(formRef.current, failure) ?? errorMessage(failure),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      ref={formRef}
      className={styles.editor}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <fieldset disabled={busy} className={styles.body}>
        <legend className={styles.legend}>En días normales</legend>
        <p className={styles.muted}>
          Cuando no hay una presentación especial activa, la biblioteca elige
          fotos con este criterio cada vez que se abre.
        </p>
        <Card title="Datos" level={3}>
          <FormGrid>
            <FormField label="Nombre">
              {(control) => (
                <input
                  {...control}
                  name="name"
                  required
                  maxLength={100}
                  value={config.name}
                  onChange={(event) => update({ name: event.target.value })}
                />
              )}
            </FormField>
            <FormField label="Zona horaria">
              {(control) => (
                <>
                  <input
                    {...control}
                    name="zone"
                    list="zones"
                    value={config.zone}
                    onChange={(event) => update({ zone: event.target.value })}
                  />
                  <datalist id="zones">
                    {Intl.supportedValuesOf('timeZone').map((zone) => (
                      <option key={zone}>{zone}</option>
                    ))}
                  </datalist>
                </>
              )}
            </FormField>
            <FormField label="Descripción (opcional)" wide>
              {(control) => (
                <textarea
                  {...control}
                  name="description"
                  maxLength={400}
                  value={config.description}
                  onChange={(event) =>
                    update({ description: event.target.value })
                  }
                />
              )}
            </FormField>
          </FormGrid>
        </Card>
        <Card title="Qué fotos se eligen" level={3}>
          <FormGrid>
            <FormField label="Criterio de selección">
              {(control) => (
                <select
                  {...control}
                  name="criterion"
                  value={config.criterion}
                  onChange={(event) =>
                    update({
                      criterion: event.target
                        .value as Presentation['criterion'],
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
              )}
            </FormField>
            {config.criterion === 'year' && (
              <FormField label="Año">
                {(control) => (
                  <input
                    {...control}
                    name="year"
                    type="number"
                    min={1}
                    max={9999}
                    value={Number.isNaN(config.year) ? '' : config.year}
                    onChange={(event) =>
                      update({ year: event.target.valueAsNumber })
                    }
                  />
                )}
              </FormField>
            )}
            {config.criterion === 'range' && (
              <>
                <FormField label="Desde">
                  {(control) => (
                    <input
                      {...control}
                      name="from"
                      type="date"
                      value={config.from}
                      onChange={(event) => update({ from: event.target.value })}
                    />
                  )}
                </FormField>
                <FormField label="Hasta">
                  {(control) => (
                    <input
                      {...control}
                      name="to"
                      type="date"
                      value={config.to}
                      onChange={(event) => update({ to: event.target.value })}
                    />
                  )}
                </FormField>
              </>
            )}
            {(config.criterion === 'folder' ||
              config.criterion === 'album') && (
              <>
                <FormField label="Buscar por nombre">
                  {(control) => (
                    <input
                      {...control}
                      type="search"
                      maxLength={120}
                      value={filter}
                      onChange={(event) => setFilter(event.target.value)}
                    />
                  )}
                </FormField>
                <FormField label={criteria[config.criterion]}>
                  {(control) => (
                    <select
                      {...control}
                      name="collection"
                      value={config.collection ?? ''}
                      onChange={(event) =>
                        update({ collection: event.target.value || null })
                      }
                    >
                      <option value="">Elige una opción</option>
                      {collections.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  )}
                </FormField>
              </>
            )}
            <FormField label="Cantidad de fotos">
              {(control) => (
                <input
                  {...control}
                  name="count"
                  type="number"
                  min={1}
                  max={100}
                  value={Number.isNaN(config.count) ? '' : config.count}
                  onChange={(event) =>
                    update({ count: event.target.valueAsNumber })
                  }
                />
              )}
            </FormField>
            <FormField label="Orden">
              {(control) => (
                <select
                  {...control}
                  name="order"
                  value={config.order}
                  onChange={(event) =>
                    update({
                      order: event.target.value as Presentation['order'],
                    })
                  }
                >
                  <option value="recent">Más recientes</option>
                  <option value="oldest">Más antiguas</option>
                  <option value="random">Aleatorio</option>
                </select>
              )}
            </FormField>
          </FormGrid>
          {config.criterion === 'today' && (
            <p className={styles.muted}>
              Se usa el día de hoy en la zona elegida.
            </p>
          )}
        </Card>
        <Card title="Reproducción" level={3}>
          <FormGrid>
            <FormField label="Segundos por foto">
              {(control) => (
                <input
                  {...control}
                  name="seconds"
                  type="number"
                  min={2}
                  max={120}
                  value={Number.isNaN(config.seconds) ? '' : config.seconds}
                  onChange={(event) =>
                    update({ seconds: event.target.valueAsNumber })
                  }
                />
              )}
            </FormField>
            <FormField label="Transición">
              {(control) => (
                <select
                  {...control}
                  name="transition"
                  value={config.transition}
                  onChange={(event) =>
                    update({
                      transition: event.target
                        .value as Presentation['transition'],
                    })
                  }
                >
                  <option value="fade">Fundido</option>
                  <option value="none">Directa</option>
                </select>
              )}
            </FormField>
          </FormGrid>
          <Switch
            label="Iniciar automáticamente"
            checked={config.autoplay ?? true}
            onChange={(event) => update({ autoplay: event.target.checked })}
          />
          <Switch
            label="Activar presentación"
            checked={config.enabled}
            onChange={(event) => update({ enabled: event.target.checked })}
          />
        </Card>
        <Suggestions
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
        />
        {formErrors.summary}
        {error && <Feedback error>{error}</Feedback>}
        <ActionBar
          start={
            saved ? (
              <Button
                type="button"
                variant="danger"
                onClick={() => setRemoving(true)}
              >
                Eliminar
              </Button>
            ) : undefined
          }
        >
          <Button type="submit">
            {config.enabled ? 'Guardar y activar' : 'Guardar desactivada'}
          </Button>
        </ActionBar>
      </fieldset>
      {removing && (
        <ConfirmDialog
          title="Eliminar presentación"
          message="Se eliminará la presentación. Las fotos se conservan en la biblioteca."
          confirmLabel="Eliminar"
          danger
          onConfirm={async () => {
            await api.savePresentation(initial, false, true);
            reload();
          }}
          onClose={() => setRemoving(false)}
        />
      )}
    </form>
  );
}

function stateLabel(item: PresentationEntry) {
  if (item.state) return item.state;
  return item.enabled ? 'Activa' : 'Desactivada';
}

export function Presentations() {
  const [list, setList] = useState<PresentationEntry[]>([]);
  const [draft, setDraft] = useState<Presentation>();
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState<{ target?: string | undefined }>({});
  useEffect(() => {
    const request = new AbortController();
    void api.presentations(request.signal).then(
      (result) => {
        if (request.signal.aborted) return;
        setList(result);
        const chosen =
          result.find((item) => item.id === refresh.target) ??
          result.find((item) => item.normal);
        setDraft(chosen ? presentationConfig(chosen) : createShow(true));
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
  const specials = list.filter((item) => !item.normal);
  const normal = list.find((item) => item.normal);
  const reload = (id?: string) => {
    setDraft(undefined);
    setRefresh({ target: id });
  };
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
        <nav className={styles.list} aria-label="Presentaciones guardadas">
          <button
            type="button"
            className={styles.option}
            aria-pressed={draft?.normal === true}
            onClick={() =>
              setDraft(normal ? presentationConfig(normal) : createShow(true))
            }
          >
            <strong>En días normales</strong>
            <small>
              {normal ? criteria[normal.criterion] : 'Sin configurar'}
            </small>
          </button>
          <h2 className={styles.listTitle}>Especiales</h2>
          {specials.length === 0 && (
            <EmptyState
              title="Sin presentaciones especiales"
              description="Crea una para celebrar fechas como Navidad o un cumpleaños."
            />
          )}
          {specials.map((item) => (
            <button
              type="button"
              key={item.id}
              className={styles.option}
              aria-pressed={draft?.id === item.id}
              onClick={() => setDraft(presentationConfig(item))}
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
              <small>{describeSchedule(item)}</small>
              <small>
                {stateLabel(item)} · {item.approved.length} fotos · Prioridad{' '}
                {item.priority}
              </small>
            </button>
          ))}
        </nav>
        {draft &&
          (draft.normal ? (
            <NormalEditor
              key={draft.id}
              initial={draft}
              saved={list.some((item) => item.id === draft.id)}
              reload={reload}
            />
          ) : (
            <PresentationWizard
              key={draft.id}
              initial={draft}
              saved={list.some((item) => item.id === draft.id)}
              onClose={() =>
                setDraft(normal ? presentationConfig(normal) : createShow(true))
              }
              onSaved={reload}
            />
          ))}
      </div>
    </div>
  );
}
