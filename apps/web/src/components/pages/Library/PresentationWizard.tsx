import {
  describePresentationSearch,
  type Presentation,
  type PresentationMatch,
  presentationSchema,
} from '@photos/shared';
import { ActionBar } from '@photos/ui/ActionBar';
import { Card } from '@photos/ui/Card';
import { ChoiceCard, ChoiceGroup } from '@photos/ui/ChoiceCard';
import { ConfirmDialog } from '@photos/ui/ConfirmDialog';
import { FormField, FormGrid } from '@photos/ui/FormField';
import { IconButton } from '@photos/ui/IconButton';
import { Stepper } from '@photos/ui/Stepper';
import { SummaryLayout } from '@photos/ui/SummaryLayout';
import { Switch } from '@photos/ui/Switch';
import { useCallback, useState } from 'react';
import { api, errorMessage } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { MediaImage } from './MediaImage';
import { Memories } from './Memories';
import {
  MonthDayField,
  matchCaption,
  SearchStep,
} from './PresentationSearchStep';
import styles from './PresentationWizard.module.css';
import {
  type AnnualWindow,
  annualWindow,
  buildSearch,
  composeAnnual,
  describeSchedule,
  type SearchDraft,
  searchDraft,
} from './presentationDraft';

const steps = ['Elegir fotos', 'Revisar selección', 'Programar'] as const;
const reviewPage = 48;

function today() {
  const now = new Date();
  return new Date(now.valueOf() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}

function validZone(zone: string) {
  try {
    new Intl.DateTimeFormat('es', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

function ReviewStep({
  selected,
  onSelected,
  known,
  onKnown,
  config,
}: {
  selected: string[];
  onSelected(ids: string[]): void;
  known: Map<string, PresentationMatch>;
  onKnown(matches: PresentationMatch[]): void;
  config: Presentation;
}) {
  const [offset, setOffset] = useState(0);
  const [order, setOrder] = useState<Presentation['order']>(config.order);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(false);
  const visible = selected.slice(offset, offset + reviewPage);
  function shift(index: number, delta: number) {
    const next = selected.slice();
    const [id] = next.splice(index, 1);
    if (id) next.splice(index + delta, 0, id);
    onSelected(next);
  }
  async function sort() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const { items } = await api.sortPresentationPhotos({
        ids: selected,
        order,
        seed: crypto.randomUUID().slice(0, 8),
      });
      onKnown(items);
      onSelected(items.map((item) => item.id));
      setOffset(0);
      const dropped = selected.length - items.length;
      setMessage(
        dropped
          ? `Selección ordenada. Se quitaron ${dropped} fotos que ya no están disponibles.`
          : 'Selección ordenada.',
      );
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Card
        title={`Tu selección (${selected.length})`}
        description="Las fotos se muestran en este orden. Puedes moverlas o quitarlas."
        level={3}
        actions={
          <div className={styles.toolbar}>
            <FormField label="Ordenar por">
              {(control) => (
                <select
                  {...control}
                  value={order}
                  onChange={(event) =>
                    setOrder(event.target.value as Presentation['order'])
                  }
                >
                  <option value="recent">Más recientes primero</option>
                  <option value="oldest">Más antiguas primero</option>
                  <option value="random">Aleatorio</option>
                </select>
              )}
            </FormField>
            <Button
              type="button"
              variant="secondary"
              disabled={busy || selected.length < 2}
              onClick={() => void sort()}
            >
              Aplicar orden
            </Button>
          </div>
        }
      >
        {error && <Feedback error>{error}</Feedback>}
        {message && <Feedback>{message}</Feedback>}
        {selected.length === 0 ? (
          <p className={styles.note}>
            Aún no hay fotos. Vuelve al paso anterior para elegirlas.
          </p>
        ) : (
          <ol className={styles.review} start={offset + 1}>
            {visible.map((id, position) => {
              const index = offset + position;
              const caption = matchCaption(known.get(id));
              return (
                <li key={id}>
                  <MediaImage
                    id={id}
                    kind="thumbnail"
                    alt={`Foto ${index + 1}`}
                    lazy
                  />
                  <span className={styles.caption}>
                    {index + 1}. {caption ?? 'Foto'}
                  </span>
                  <span className={styles.itemActions}>
                    <IconButton
                      label="Mover antes"
                      icon="previous"
                      disabled={index === 0}
                      onClick={() => shift(index, -1)}
                    />
                    <IconButton
                      label="Mover después"
                      icon="next"
                      disabled={index === selected.length - 1}
                      onClick={() => shift(index, 1)}
                    />
                    <IconButton
                      label="Quitar de la selección"
                      icon="close"
                      onClick={() =>
                        onSelected(selected.filter((value) => value !== id))
                      }
                    />
                  </span>
                </li>
              );
            })}
          </ol>
        )}
        {selected.length > reviewPage && (
          <ActionBar
            start={
              <span className={styles.note}>
                {offset + 1}–{Math.min(offset + reviewPage, selected.length)} de{' '}
                {selected.length}
              </span>
            }
          >
            <Button
              type="button"
              variant="secondary"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - reviewPage))}
            >
              Anterior
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={offset + reviewPage >= selected.length}
              onClick={() => setOffset(offset + reviewPage)}
            >
              Siguiente
            </Button>
          </ActionBar>
        )}
      </Card>
      <Button
        type="button"
        variant="secondary"
        disabled={!selected.length}
        onClick={() => setPreview(!preview)}
      >
        {preview ? 'Cerrar vista previa' : 'Ver vista previa'}
      </Button>
      {preview && (
        <Memories
          preview={{
            ids: selected,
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

function ScheduleStep({
  config,
  update,
  annual,
  onAnnual,
  confirmed,
  onConfirmed,
  errors,
}: {
  config: Presentation;
  update(patch: Partial<Presentation>): void;
  annual: AnnualWindow;
  onAnnual(window: AnnualWindow): void;
  confirmed: boolean;
  onConfirmed(value: boolean): void;
  errors: Record<string, string>;
}) {
  return (
    <>
      <Card title="Datos de la presentación" level={3}>
        <FormGrid>
          <FormField label="Nombre" error={errors.name}>
            {(control) => (
              <input
                {...control}
                required
                maxLength={100}
                value={config.name}
                onChange={(event) => update({ name: event.target.value })}
              />
            )}
          </FormField>
          <FormField
            label="Prioridad"
            hint="Si coinciden varias, gana la mayor (0–100)."
            error={errors.priority}
          >
            {(control) => (
              <input
                {...control}
                type="number"
                min={0}
                max={100}
                value={Number.isNaN(config.priority) ? '' : config.priority}
                onChange={(event) =>
                  update({ priority: event.target.valueAsNumber })
                }
              />
            )}
          </FormField>
          <FormField label="Descripción" wide>
            {(control) => (
              <textarea
                {...control}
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
      <ChoiceGroup legend="¿Cuándo se muestra?">
        <ChoiceCard
          name="presentation-schedule"
          value="now"
          icon="play"
          title="Siempre"
          description="Desde que la actives hasta que la desactives."
          checked={config.schedule === 'now'}
          onChange={() => update({ schedule: 'now' })}
        />
        <ChoiceCard
          name="presentation-schedule"
          value="once"
          icon="calendar"
          title="Entre dos fechas"
          description="Un periodo concreto, con fecha y hora."
          checked={config.schedule === 'once'}
          onChange={() => {
            const start =
              config.start.slice(0, 4) < '2010'
                ? `${today()}T00:00`
                : config.start;
            const end =
              config.end > start
                ? config.end
                : `${new Date(Date.parse(`${start.slice(0, 10)}T00:00Z`) + 86400000).toISOString().slice(0, 10)}T00:00`;
            update({ schedule: 'once', start, end });
          }}
        />
        <ChoiceCard
          name="presentation-schedule"
          value="annual"
          icon="clock"
          title="Cada año"
          description="Las mismas fechas todos los años, como Navidad."
          checked={config.schedule === 'annual'}
          onChange={() => {
            const window = composeAnnual(annual);
            update({ schedule: 'annual', ...(window ?? {}) });
          }}
        />
      </ChoiceGroup>
      {config.schedule === 'once' && (
        <Card title="Periodo" level={3}>
          <FormGrid>
            <FormField label="Inicio">
              {(control) => (
                <input
                  {...control}
                  type="datetime-local"
                  value={config.start}
                  onChange={(event) => update({ start: event.target.value })}
                />
              )}
            </FormField>
            <FormField label="Fin" error={errors.schedule}>
              {(control) => (
                <input
                  {...control}
                  type="datetime-local"
                  value={config.end}
                  onChange={(event) => update({ end: event.target.value })}
                />
              )}
            </FormField>
          </FormGrid>
        </Card>
      )}
      {config.schedule === 'annual' && (
        <Card
          title="Cada año"
          description="Si el final es anterior al inicio, el periodo cruza el fin de año."
          level={3}
        >
          <FormGrid>
            <MonthDayField
              label="Desde el"
              value={annual.fromDay}
              onChange={(fromDay) => onAnnual({ ...annual, fromDay })}
            />
            <FormField label="A las">
              {(control) => (
                <input
                  {...control}
                  type="time"
                  value={annual.fromTime}
                  onChange={(event) =>
                    onAnnual({ ...annual, fromTime: event.target.value })
                  }
                />
              )}
            </FormField>
            <MonthDayField
              label="Hasta el"
              value={annual.toDay}
              onChange={(toDay) => onAnnual({ ...annual, toDay })}
            />
            <FormField label="A las" error={errors.schedule}>
              {(control) => (
                <input
                  {...control}
                  type="time"
                  value={annual.toTime}
                  onChange={(event) =>
                    onAnnual({ ...annual, toTime: event.target.value })
                  }
                />
              )}
            </FormField>
          </FormGrid>
        </Card>
      )}
      <Card title="Reproducción" level={3}>
        <FormGrid>
          <FormField label="Zona horaria" error={errors.zone}>
            {(control) => (
              <>
                <input
                  {...control}
                  list="presentation-zones"
                  value={config.zone}
                  onChange={(event) => update({ zone: event.target.value })}
                />
                <datalist id="presentation-zones">
                  {Intl.supportedValuesOf('timeZone').map((zone) => (
                    <option key={zone}>{zone}</option>
                  ))}
                </datalist>
              </>
            )}
          </FormField>
          <FormField label="Segundos por foto" error={errors.seconds}>
            {(control) => (
              <input
                {...control}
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
          description="Desactivada, se guarda sin mostrarse."
          checked={config.enabled}
          onChange={(event) => update({ enabled: event.target.checked })}
        />
        {config.enabled && (
          <label className={styles.notice}>
            <input
              type="checkbox"
              required
              checked={confirmed}
              onChange={(event) => onConfirmed(event.target.checked)}
            />
            <span>
              Las fotografías seleccionadas serán visibles para todos los
              usuarios de Photos durante esta presentación, aunque no tengan
              acceso a sus carpetas originales.
            </span>
          </label>
        )}
      </Card>
    </>
  );
}

/** Guided three-step assistant for special presentations (ADR 028 snapshot model). */
export function PresentationWizard({
  initial,
  saved,
  onClose,
  onSaved,
}: {
  initial: Presentation;
  saved: boolean;
  onClose(): void;
  onSaved(id?: string): void;
}) {
  const [step, setStep] = useState(saved ? 2 : 0);
  const [config, setConfig] = useState(initial);
  const [draft, setDraft] = useState<SearchDraft>(() =>
    searchDraft(initial.search, today()),
  );
  const [order, setOrder] = useState<Presentation['order']>(initial.order);
  const [seed] = useState(() => crypto.randomUUID().slice(0, 8));
  const [selected, setSelected] = useState(initial.approved);
  const [known, setKnown] = useState(
    () => new Map<string, PresentationMatch>(),
  );
  const [annual, setAnnual] = useState(() => {
    const window = annualWindow(initial);
    return initial.schedule === 'annual'
      ? window
      : { ...window, fromTime: '00:00', toTime: '23:59' };
  });
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [removing, setRemoving] = useState(false);
  const remember = useCallback((matches: PresentationMatch[]) => {
    setKnown((previous) => {
      if (matches.every((match) => previous.has(match.id))) return previous;
      const next = new Map(previous);
      for (const match of matches) next.set(match.id, match);
      return next;
    });
  }, []);
  function update(patch: Partial<Presentation>) {
    setConfirmed(false);
    setErrors({});
    setConfig((previous) => ({ ...previous, ...patch }));
  }
  function choose(ids: string[]) {
    setConfirmed(false);
    setSelected(ids);
  }
  function changeAnnual(window: AnnualWindow) {
    setAnnual(window);
    const composed = composeAnnual(window);
    if (composed) update(composed);
    else setErrors({ schedule: 'El inicio y el fin no pueden coincidir.' });
  }
  const search = buildSearch(draft);
  const final: Presentation = {
    ...config,
    approved: selected,
    order,
    ...(search ? { search } : {}),
  };
  function validate() {
    const found: Record<string, string> = {};
    if (!final.name.trim())
      found.name = 'Escribe un nombre de 1 a 100 caracteres.';
    if (
      !Number.isInteger(final.priority) ||
      final.priority < 0 ||
      final.priority > 100
    )
      found.priority = 'Indica una prioridad entera de 0 a 100.';
    if (
      !Number.isInteger(final.seconds) ||
      final.seconds < 2 ||
      final.seconds > 120
    )
      found.seconds = 'Elige entre 2 y 120 segundos por foto.';
    if (!validZone(final.zone))
      found.zone =
        'Indica una zona horaria válida, por ejemplo America/Bogota.';
    if (final.schedule === 'once' && !(final.start < final.end))
      found.schedule = 'El fin debe ser posterior al inicio.';
    if (final.schedule === 'annual' && !composeAnnual(annual))
      found.schedule = 'El inicio y el fin no pueden coincidir.';
    setErrors(found);
    return Object.keys(found).length === 0;
  }
  async function save() {
    if (!validate()) return;
    if (final.enabled && !selected.length) {
      setError('Añade al menos una foto antes de activar la presentación.');
      return;
    }
    if (final.enabled && !confirmed) {
      setError('Confirma que las fotos serán visibles para toda la familia.');
      return;
    }
    const parsed = presentationSchema.safeParse(final);
    if (!parsed.success) {
      setError('Revisa los datos de la presentación antes de guardar.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.savePresentation(parsed.data, confirmed);
      onSaved(parsed.data.id);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  const canContinue = step === 0 ? selected.length > 0 : true;
  return (
    <section className={styles.wizard} aria-labelledby="presentation-wizard">
      <header className={styles.header}>
        <h2 id="presentation-wizard">
          {saved ? config.name : 'Nueva presentación'}
        </h2>
        <Stepper
          steps={steps}
          current={step}
          label="Pasos de la presentación"
          onSelect={setStep}
        />
      </header>
      <SummaryLayout
        summary={
          <Card title="Resumen" level={3}>
            <dl className={styles.summary}>
              <dt>Fotos</dt>
              <dd>{selected.length} seleccionadas</dd>
              <dt>Criterio</dt>
              <dd>
                {search ? describePresentationSearch(search) : 'Sin completar'}
              </dd>
              <dt>Cuándo</dt>
              <dd>{describeSchedule(final)}</dd>
              <dt>Prioridad</dt>
              <dd>{Number.isNaN(final.priority) ? '—' : final.priority}</dd>
              <dt>Estado</dt>
              <dd>{final.enabled ? 'Activa' : 'Desactivada'}</dd>
            </dl>
          </Card>
        }
      >
        <fieldset disabled={busy} className={styles.body}>
          <legend className="sr-only">{steps[step]}</legend>
          {step === 0 && (
            <SearchStep
              draft={draft}
              onDraft={setDraft}
              order={order}
              onOrder={setOrder}
              seed={seed}
              selected={selected}
              onSelected={choose}
              known={known}
              onKnown={remember}
            />
          )}
          {step === 1 && (
            <ReviewStep
              selected={selected}
              onSelected={choose}
              known={known}
              onKnown={remember}
              config={final}
            />
          )}
          {step === 2 && (
            <ScheduleStep
              config={config}
              update={update}
              annual={annual}
              onAnnual={changeAnnual}
              confirmed={confirmed}
              onConfirmed={setConfirmed}
              errors={errors}
            />
          )}
          {error && <Feedback error>{error}</Feedback>}
        </fieldset>
      </SummaryLayout>
      <ActionBar
        start={
          saved ? (
            <Button
              type="button"
              variant="danger"
              disabled={busy}
              onClick={() => setRemoving(true)}
            >
              Eliminar
            </Button>
          ) : undefined
        }
      >
        <Button type="button" variant="subtle" onClick={onClose}>
          Cancelar
        </Button>
        {step > 0 && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => setStep(step - 1)}
          >
            Atrás
          </Button>
        )}
        {step < steps.length - 1 ? (
          <Button
            type="button"
            disabled={!canContinue}
            title={canContinue ? undefined : 'Elige al menos una foto.'}
            onClick={() => setStep(step + 1)}
          >
            Siguiente
          </Button>
        ) : (
          <Button type="button" disabled={busy} onClick={() => void save()}>
            {final.enabled ? 'Guardar y activar' : 'Guardar desactivada'}
          </Button>
        )}
      </ActionBar>
      {removing && (
        <ConfirmDialog
          title="Eliminar presentación"
          message="Se eliminará la presentación. Las fotos se conservan en la biblioteca."
          confirmLabel="Eliminar"
          danger
          onConfirm={async () => {
            await api.savePresentation(initial, false, true);
            onSaved();
          }}
          onClose={() => setRemoving(false)}
        />
      )}
    </section>
  );
}
