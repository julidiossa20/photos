import { Button } from '@photos/ui/Button';
import { CheckboxField } from '@photos/ui/CheckboxField';
import { Feedback } from '@photos/ui/Feedback';
import { InputField } from '@photos/ui/InputField';
import { type FormEvent, useEffect, useState } from 'react';
import { api, json, message } from '../../../client';
import { offset } from '../../../utils/homePresentation';
import {
  daysBetween,
  type MealView,
  nextPeriodStart,
  rangeLabel,
} from '../../../utils/periods';
import { type PeriodChoice, PeriodFields, resolvePeriod } from './PeriodFields';

type Preview = { source: number; destination: number; duplicates: number };
type Result = { copied: number; skipped: number; replaced: number };
const meals = (count: number) =>
  count === 1 ? '1 comida' : `${count} comidas`;

/** Copies the meals of one period to another date, warning before touching the destination. */
export function CopyMeals({
  view,
  anchor,
  onCancel,
  onDone,
}: {
  view: MealView;
  anchor: string;
  onCancel(): void;
  onDone(notice: string): void;
}) {
  const [choice, setChoice] = useState<PeriodChoice>(view);
  const [custom, setCustom] = useState({ start: anchor, end: anchor });
  const [destination, setDestination] = useState(nextPeriodStart(view, anchor));
  const [preview, setPreview] = useState<Preview>();
  const [replace, setReplace] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const resolved = resolvePeriod(choice, anchor, custom);
  const source = resolved.period;
  const target =
    source && destination
      ? { start: destination, end: offset(destination, daysBetween(source)) }
      : undefined;
  const overlaps = Boolean(
    source &&
      target &&
      target.start <= source.end &&
      target.end >= source.start,
  );
  const request =
    source && target && !overlaps
      ? { start: source.start, end: source.end, destination }
      : undefined;
  const key = JSON.stringify(request ?? null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` summarises the request.
  useEffect(() => {
    setPreview(undefined);
    setReplace(false);
    setConfirmed(false);
    if (!request) return;
    const controller = new AbortController();
    const timer = setTimeout(
      () =>
        void api
          .home<Preview>(
            '/meals/copy',
            json('POST', { ...request, preview: true }),
            controller.signal,
          )
          .then(
            (value) => {
              if (!controller.signal.aborted) {
                setPreview(value);
                setError('');
              }
            },
            (failure) => {
              if (!controller.signal.aborted) setError(message(failure));
            },
          ),
      250,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !request || !preview) return;
    setBusy(true);
    setError('');
    try {
      const result = await api.home<Result>(
        '/meals/copy',
        json('POST', { ...request, replace }),
      );
      onDone(
        [
          result.copied
            ? `Se copiaron ${meals(result.copied)}.`
            : 'No había comidas nuevas que copiar.',
          result.skipped
            ? `${meals(result.skipped)} ya estaban planificadas y se conservaron.`
            : '',
          result.replaced
            ? `Se retiraron ${meals(result.replaced)} del destino.`
            : '',
        ]
          .filter(Boolean)
          .join(' '),
      );
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }

  const copies = preview
    ? replace
      ? preview.source
      : preview.source - preview.duplicates
    : 0;
  return (
    <form className="home-fields" onSubmit={(event) => void submit(event)}>
      <PeriodFields
        label="Copiar desde"
        anchor={anchor}
        choice={choice}
        custom={custom}
        setChoice={setChoice}
        setCustom={setCustom}
        error={resolved.error}
      />
      <fieldset className="home-form-group">
        <legend>Pegar a partir de</legend>
        <InputField
          name="destination"
          label="Primer día del destino"
          type="date"
          required
          value={destination}
          error={
            overlaps
              ? 'El destino no puede coincidir con las fechas de origen.'
              : undefined
          }
          onChange={(event) => setDestination(event.currentTarget.value)}
        />
        {target && !overlaps && (
          <p className="home-muted">Destino: {rangeLabel(target)}.</p>
        )}
      </fieldset>
      {source && !overlaps && (
        <div role="status" className="home-copy-summary">
          {!preview ? (
            <p className="home-muted">Comprobando las fechas…</p>
          ) : preview.source === 0 ? (
            <p>
              No hay comidas en {rangeLabel(source).toLowerCase()}. Elige otro
              periodo de origen.
            </p>
          ) : (
            <p>
              Origen: <strong>{meals(preview.source)}</strong> en{' '}
              {rangeLabel(source).toLowerCase()}.
            </p>
          )}
        </div>
      )}
      {preview && preview.source > 0 && preview.destination > 0 && (
        <fieldset className="home-form-group">
          <legend>El destino ya tiene {meals(preview.destination)}</legend>
          <label className="home-check">
            <input
              type="radio"
              name="mode"
              checked={!replace}
              onChange={() => {
                setReplace(false);
                setConfirmed(false);
              }}
            />{' '}
            Conservarlas y añadir las que falten
            {preview.duplicates
              ? ` (se omiten ${meals(preview.duplicates)} repetidas)`
              : ''}
          </label>
          <label className="home-check">
            <input
              type="radio"
              name="mode"
              checked={replace}
              onChange={() => setReplace(true)}
            />{' '}
            Sustituirlas por las del origen
          </label>
          {replace && (
            <CheckboxField
              label={`Entiendo que se retirarán ${meals(preview.destination)} del destino`}
              checked={confirmed}
              onChange={(event) => setConfirmed(event.currentTarget.checked)}
            />
          )}
        </fieldset>
      )}
      {error && <Feedback error>{error}</Feedback>}
      <div className="home-form-save">
        <Button type="button" variant="subtle" onClick={onCancel}>
          Cancelar
        </Button>
        <Button
          variant={replace ? 'danger' : undefined}
          disabled={busy || !preview || copies <= 0 || (replace && !confirmed)}
        >
          {busy
            ? 'Copiando…'
            : copies > 0
              ? `Copiar ${meals(copies)}`
              : 'Nada que copiar'}
        </Button>
      </div>
    </form>
  );
}
