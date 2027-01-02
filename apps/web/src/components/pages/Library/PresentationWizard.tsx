import {
  describePresentationSearch,
  type Presentation,
  type PresentationMatch,
  presentationConfig,
  presentationSchema,
} from '@photos/shared';
import { ActionBar } from '@photos/ui/ActionBar';
import { Card } from '@photos/ui/Card';
import { ChoiceCard, ChoiceGroup } from '@photos/ui/ChoiceCard';
import { ConfirmDialog } from '@photos/ui/ConfirmDialog';
import {
  FieldError,
  FormErrorSummary,
  FormField,
  FormGrid,
} from '@photos/ui/FormField';
import { IconButton } from '@photos/ui/IconButton';
import { Stepper } from '@photos/ui/Stepper';
import { SummaryLayout } from '@photos/ui/SummaryLayout';
import { Switch } from '@photos/ui/Switch';
import { useCallback, useEffect, useRef, useState } from 'react';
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
  monthDayLabel,
  type PresentationField,
  type PresentationIssue,
  presentationIssue,
  presentationIssues,
  type SearchDraft,
  saveFailure,
  searchDraft,
  suggestedAnnual,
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
  suggestion,
  onSuggest,
}: {
  config: Presentation;
  update(patch: Partial<Presentation>): void;
  annual: AnnualWindow;
  onAnnual(window: AnnualWindow): void;
  confirmed: boolean;
  onConfirmed(value: boolean): void;
  errors: Partial<Record<PresentationField, string>>;
  suggestion: AnnualWindow | null;
  onSuggest(window: AnnualWindow): void;
}) {
  const validPriority =
    Number.isInteger(config.priority) &&
    config.priority >= 0 &&
    config.priority <= 100;
  const validSeconds =
    Number.isInteger(config.seconds) &&
    config.seconds >= 2 &&
    config.seconds <= 120;
  const suggestionApplies =
    suggestion &&
    !(
      config.schedule === 'annual' &&
      annual.fromDay === suggestion.fromDay &&
      annual.toDay === suggestion.toDay
    );
  return (
    <>
      <Card title="Datos de la presentación" level={3}>
        <FormGrid>
          <FormField label="Nombre" error={errors.name}>
            {(control) => (
              <input
                {...control}
                data-field="name"
                required
                maxLength={100}
                value={config.name}
                onChange={(event) => update({ name: event.target.value })}
              />
            )}
          </FormField>
          <FormField
            label="Prioridad"
            hint="Número entero de 0 a 100. Si coinciden varias, gana la mayor."
            hintTone={validPriority ? 'valid' : 'neutral'}
            error={errors.priority}
          >
            {(control) => (
              <input
                {...control}
                data-field="priority"
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                step={1}
                value={Number.isNaN(config.priority) ? '' : config.priority}
                onChange={(event) =>
                  update({ priority: event.target.valueAsNumber })
                }
              />
            )}
          </FormField>
          <FormField
            label="Descripción (opcional)"
            hint="Hasta 400 caracteres."
            error={errors.description}
            wide
          >
            {(control) => (
              <textarea
                {...control}
                data-field="description"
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
      {suggestionApplies && (
        <div className={styles.suggestion}>
          <p>
            Buscaste fotos de las mismas fechas de cada año (del{' '}
            {monthDayLabel(suggestion.fromDay)} al{' '}
            {monthDayLabel(suggestion.toDay)}). Puedes repetir también la
            reproducción cada año en esas fechas.
          </p>
          <Button
            type="button"
            variant="secondary"
            onClick={() => onSuggest(suggestion)}
          >
            Reproducir cada año en esas fechas
          </Button>
        </div>
      )}
      <ChoiceGroup legend="Fechas de reproducción: ¿cuándo se muestra?">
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
        <Card
          title="Fechas de reproducción"
          description="Cuándo se muestra la presentación. No cambia qué fotos elegiste."
          level={3}
        >
          <FormGrid>
            <FormField label="Inicio" error={errors.start}>
              {(control) => (
                <input
                  {...control}
                  data-field="start"
                  type="datetime-local"
                  step={60}
                  value={config.start}
                  onChange={(event) =>
                    update({ start: event.target.value.slice(0, 16) })
                  }
                />
              )}
            </FormField>
            <FormField
              label="Fin"
              hint="Posterior al inicio."
              hintTone={config.start < config.end ? 'valid' : 'neutral'}
              error={errors.end}
            >
              {(control) => (
                <input
                  {...control}
                  data-field="end"
                  type="datetime-local"
                  step={60}
                  min={config.start}
                  value={config.end}
                  onChange={(event) =>
                    update({ end: event.target.value.slice(0, 16) })
                  }
                />
              )}
            </FormField>
          </FormGrid>
        </Card>
      )}
      {config.schedule === 'annual' && (
        <Card
          title="Fechas de reproducción cada año"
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
            <FormField label="A las" error={errors.annual}>
              {(control) => (
                <input
                  {...control}
                  data-field="annual"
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
                  data-field="zone"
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
          <FormField
            label="Segundos por foto"
            hint="Número entero de 2 a 120."
            hintTone={validSeconds ? 'valid' : 'neutral'}
            error={errors.seconds}
          >
            {(control) => (
              <input
                {...control}
                data-field="seconds"
                type="number"
                inputMode="numeric"
                min={2}
                max={120}
                step={1}
                value={Number.isNaN(config.seconds) ? '' : config.seconds}
                onChange={(event) =>
                  update({ seconds: event.target.valueAsNumber })
                }
              />
            )}
          </FormField>
          <FormField label="Transición" error={errors.transition}>
            {(control) => (
              <select
                {...control}
                data-field="transition"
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
          <div data-invalid={errors.confirm ? true : undefined}>
            <label className={styles.notice}>
              <input
                type="checkbox"
                data-field="confirm"
                required
                checked={confirmed}
                aria-invalid={errors.confirm ? true : undefined}
                aria-describedby={
                  errors.confirm ? 'presentation-confirm-error' : undefined
                }
                onChange={(event) => onConfirmed(event.target.checked)}
              />
              <span>
                Las fotografías seleccionadas serán visibles para todos los
                usuarios de Photos durante esta presentación, aunque no tengan
                acceso a sus carpetas originales.
              </span>
            </label>
            {errors.confirm && (
              <FieldError id="presentation-confirm-error">
                {errors.confirm}
              </FieldError>
            )}
          </div>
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
  const [issues, setIssues] = useState<PresentationIssue[]>([]);
  const [focusField, setFocusField] = useState<PresentationField>();
  const [removing, setRemoving] = useState(false);
  const saving = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  // On narrow screens the wizard opens below the list; bring it into view.
  useEffect(() => {
    const top = heading.current?.getBoundingClientRect().top ?? 0;
    if (top > window.innerHeight / 2)
      heading.current?.scrollIntoView?.({ block: 'start' });
  }, []);
  const remember = useCallback((matches: PresentationMatch[]) => {
    setKnown((previous) => {
      if (matches.every((match) => previous.has(match.id))) return previous;
      const next = new Map(previous);
      for (const match of matches) next.set(match.id, match);
      return next;
    });
  }, []);
  useEffect(() => {
    if (!focusField) return;
    const target = document.querySelector<HTMLElement>(
      `[data-field="${focusField}"]`,
    );
    if (!target) return;
    target.focus();
    target.scrollIntoView?.({ block: 'center' });
    setFocusField(undefined);
  });
  function clearIssues(...fields: PresentationField[]) {
    setIssues((previous) =>
      previous.filter(
        (issue) => issue.field !== 'general' && !fields.includes(issue.field),
      ),
    );
  }
  function update(patch: Partial<Presentation>) {
    setConfirmed(false);
    setError('');
    clearIssues(
      ...(Object.keys(patch) as PresentationField[]),
      ...(patch.enabled === false ? (['confirm'] as const) : []),
    );
    setConfig((previous) => ({ ...previous, ...patch }));
  }
  function choose(ids: string[]) {
    setConfirmed(false);
    clearIssues('selection');
    setSelected(ids);
  }
  function changeDraft(next: SearchDraft) {
    clearIssues('search');
    setDraft(next);
  }
  function changeAnnual(window: AnnualWindow) {
    setAnnual(window);
    clearIssues('annual');
    const composed = composeAnnual(window);
    if (composed) update(composed);
    else
      setIssues((previous) => [
        ...previous,
        presentationIssue(
          'annual',
          'El inicio y el fin de cada año no pueden coincidir.',
        ),
      ]);
  }
  function show(found: PresentationIssue[]) {
    setIssues(found);
    const first = found[0];
    if (!first) return;
    setStep(first.step);
    setFocusField(first.field);
  }
  const search = buildSearch(draft);
  const suggestion = suggestedAnnual(search);
  const final: Presentation = {
    ...presentationConfig(config),
    approved: selected,
    order,
    ...(search ? { search } : {}),
  };
  function localIssues() {
    const found: PresentationIssue[] = [];

    if (final.enabled && !selected.length)
      found.push(
        presentationIssue(
          'selection',
          'Añade al menos una foto antes de activar la presentación.',
        ),
      );
    if (!final.name.trim()) found.push(presentationIssue('name'));
    if (
      !Number.isInteger(final.priority) ||
      final.priority < 0 ||
      final.priority > 100
    )
      found.push(presentationIssue('priority'));
    if (final.schedule === 'once' && !(final.start < final.end))
      found.push(
        presentationIssue(
          'end',
          'El fin de la reproducción debe ser posterior al inicio.',
        ),
      );
    if (final.schedule === 'annual' && !composeAnnual(annual))
      found.push(
        presentationIssue(
          'annual',
          'El inicio y el fin de cada año no pueden coincidir.',
        ),
      );
    if (!validZone(final.zone)) found.push(presentationIssue('zone'));
    if (
      !Number.isInteger(final.seconds) ||
      final.seconds < 2 ||
      final.seconds > 120
    )
      found.push(presentationIssue('seconds'));
    if (final.enabled && !confirmed) found.push(presentationIssue('confirm'));
    return found;
  }
  async function save() {
    if (saving.current) return;
    setError('');
    const local = localIssues();
    const parsed = presentationSchema.safeParse(final);
    const found = [
      ...local,
      ...(parsed.success
        ? []
        : presentationIssues(parsed.error.issues, final.schedule).filter(
            (issue) => !local.some((known) => known.field === issue.field),
          )),
    ].sort((a, b) => a.step - b.step);
    if (found.length || !parsed.success) {
      show(found);
      return;
    }
    saving.current = true;
    setBusy(true);
    try {
      await api.savePresentation(parsed.data, confirmed);
      onSaved(parsed.data.id);
    } catch (failure) {
      const explained = saveFailure(failure, final.schedule);
      setError(explained.message);
      show(explained.issues);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  const fieldErrors: Partial<Record<PresentationField, string>> =
    Object.fromEntries(issues.map((issue) => [issue.field, issue.message]));
  const canContinue = step === 0 ? selected.length > 0 : true;
  return (
    <section className={styles.wizard} aria-labelledby="presentation-wizard">
      <header className={styles.header}>
        <h2 id="presentation-wizard" ref={heading}>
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
              <dt>Buscar fotos de</dt>
              <dd>
                {search ? describePresentationSearch(search) : 'Sin completar'}
              </dd>
              <dt>Reproducción</dt>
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
          {step < 2 && (fieldErrors.search || fieldErrors.selection) && (
            <div
              className={styles.stepError}
              data-field={fieldErrors.search ? 'search' : 'selection'}
              tabIndex={-1}
            >
              <FieldError>
                {fieldErrors.search ?? fieldErrors.selection}
              </FieldError>
            </div>
          )}
          {step === 0 && (
            <SearchStep
              draft={draft}
              onDraft={changeDraft}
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
              onConfirmed={(value) => {
                clearIssues('confirm');
                setConfirmed(value);
              }}
              errors={fieldErrors}
              suggestion={suggestion}
              onSuggest={(window) => {
                setAnnual(window);
                const composed = composeAnnual(window);
                if (composed) update({ schedule: 'annual', ...composed });
              }}
            />
          )}
          <FormErrorSummary
            issues={issues}
            focus={false}
            onSelect={(issue) => {
              setStep(issue.step);
              setFocusField(issue.field);
            }}
          />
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
          <Button
            type="button"
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={() => void save()}
          >
            {busy
              ? 'Guardando…'
              : final.enabled
                ? 'Guardar y activar'
                : 'Guardar desactivada'}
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
