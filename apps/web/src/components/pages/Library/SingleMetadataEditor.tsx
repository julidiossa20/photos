import {
  formIssues,
  type MediaItem,
  type MediaTag,
  type MediaUpdate,
  mediaUpdateSchema,
  partialCaptureSchema,
} from '@photos/shared';
import { ActionBar } from '@photos/ui/ActionBar';
import { FieldHelp } from '@photos/ui/FieldHelp';
import { showFieldErrors } from '@photos/ui/formFeedback';
import { Switch } from '@photos/ui/Switch';
import { type FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { formatPartialCapture } from './captureDate';
import styles from './SingleMetadataEditor.module.css';
import { TagPicker } from './TagPicker';

type Precision = 'year' | 'month' | 'day' | 'datetime' | 'original';
type Capture = { precision: Precision; date: string; time: string };

const pad = (value: number) => String(value).padStart(2, '0');

function browserLocalTime(instant: string) {
  const date = new Date(instant);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function initialCapture(item: MediaItem): Capture {
  if (item.partialCapture)
    return {
      precision: item.partialCapture.precision,
      date: item.partialCapture.value,
      time: '',
    };
  const local =
    item.localTime ??
    (item.capturedAt ? browserLocalTime(item.capturedAt) : null);
  return local
    ? {
        precision: 'datetime',
        date: local.slice(0, 10),
        time: local.slice(11, 16),
      }
    : { precision: 'day', date: '', time: '' };
}

function zoneLabel(offset: number) {
  const minutes = Math.abs(offset);
  return `UTC${offset < 0 ? '−' : '+'}${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

// Keeps the zone already recorded; new times use the browser zone for that date.
function captureOffset(item: MediaItem, date: string, time: string) {
  if (item.localTime && item.captureOffsetMinutes != null)
    return item.captureOffsetMinutes;
  const local = new Date(`${date}T${time}`);
  return Number.isNaN(local.getTime()) ? 0 : -local.getTimezoneOffset();
}

const readable = new Intl.DateTimeFormat('es', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'UTC',
});

function capturePreview(item: MediaItem, { precision, date, time }: Capture) {
  if (precision === 'original')
    return 'Se usará la fecha original del archivo.';
  if (!date) return 'Sin fecha de captura.';
  if (precision === 'datetime') {
    if (!time) return 'Indica la hora.';
    const value = new Date(`${date}T${time}:00Z`);
    return Number.isNaN(value.getTime())
      ? ''
      : `${readable.format(value)} (${zoneLabel(captureOffset(item, date, time))})`;
  }
  const parsed = partialCaptureSchema.safeParse({ precision, value: date });
  return parsed.success ? formatPartialCapture(parsed.data) : '';
}

function sameTags(left: MediaTag[], right: MediaTag[]) {
  return (
    left.length === right.length &&
    left.every(({ id }) => right.some((tag) => tag.id === id))
  );
}

export type SingleMetadataDraft = {
  changes: MediaUpdate;
  usedTags: MediaTag[];
};

export function SingleMetadataEditor({
  item,
  busy,
  blocked = false,
  currentTags = [],
  albums = [],
  onCancel,
  onSubmit,
}: {
  item: MediaItem;
  busy: boolean;
  blocked?: boolean;
  currentTags?: MediaTag[];
  albums?: { id: string; name: string }[];
  onCancel(): void;
  onSubmit(draft: SingleMetadataDraft): void;
}) {
  const [title, setTitle] = useState(item.title ?? '');
  const [description, setDescription] = useState(item.description ?? '');
  const [favorite, setFavorite] = useState(Boolean(item.favorite));
  const [start] = useState(() => initialCapture(item));
  const [capture, setCapture] = useState(start);
  const [place, setPlace] = useState<{
    latitude: string;
    longitude: string;
    altitude: number | null;
  }>();
  const [coordinates, setCoordinates] = useState({
    latitude: '',
    longitude: '',
  });
  const [placeFailed, setPlaceFailed] = useState(false);
  const [tags, setTags] = useState(currentTags);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const locationId = item.hasLocation ? item.id : undefined;
  useEffect(() => {
    const empty = { latitude: '', longitude: '', altitude: null };
    if (!locationId) {
      setPlace(empty);
      return;
    }
    const request = new AbortController();
    void api.getMediaLocation(locationId, request.signal).then(
      (value) => {
        if (request.signal.aborted) return;
        if (!value) {
          setPlace(empty);
          return;
        }
        const loaded = {
          latitude: String(value.latitude),
          longitude: String(value.longitude),
          altitude: value.altitude,
        };
        setPlace(loaded);
        setCoordinates(loaded);
      },
      () => {
        if (request.signal.aborted) return;
        setPlaceFailed(true);
        setPlace(empty);
      },
    );
    return () => request.abort();
  }, [locationId]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    const changes: Record<string, unknown> = {};
    const text = (value: string | null) => value?.trim() || null;
    if (text(title) !== text(item.title)) changes.title = text(title);
    if (text(description) !== text(item.description))
      changes.description = text(description);
    if (favorite !== Boolean(item.favorite)) changes.favorite = favorite;

    const { precision, date, time } = capture;
    const captureChanged =
      precision !== start.precision ||
      date !== start.date ||
      (precision === 'datetime' && time !== start.time);
    if (captureChanged) {
      if (precision === 'original')
        changes.captureDate = { precision: 'original' };
      else if (!date) changes.captureDate = start.date ? null : undefined;
      else if (precision === 'datetime') {
        if (!time) {
          setFieldErrors({ time: 'Indica la hora o elige la precisión Día.' });
          setError('Corrige el campo «Hora» antes de guardar.');
          return;
        }
        const offset = captureOffset(item, date, time);
        const sign = offset < 0 ? '-' : '+';
        const minutes = Math.abs(offset);
        changes.capturedAt = `${date}T${time}:00${sign}${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
      } else changes.captureDate = { precision, value: date };
    }

    if (
      place &&
      (coordinates.latitude !== place.latitude ||
        coordinates.longitude !== place.longitude)
    ) {
      const latitude = coordinates.latitude.trim();
      const longitude = coordinates.longitude.trim();
      if (!latitude && !longitude)
        changes.location = place.latitude ? null : undefined;
      else
        changes.location = {
          latitude: latitude ? Number(latitude) : Number.NaN,
          longitude: longitude ? Number(longitude) : Number.NaN,
          altitude: place.altitude,
        };
    }

    if (!sameTags(tags, currentTags))
      changes.tags = {
        action: 'replace',
        selection: tags.map(({ id, revision }) => ({ id, revision })),
      };

    for (const key of Object.keys(changes))
      if (changes[key] === undefined) delete changes[key];
    if (!Object.keys(changes).length) {
      setError('No hay cambios que guardar.');
      return;
    }
    const result = mediaUpdateSchema.safeParse(changes);
    if (!result.success) {
      const marked = showFieldErrors(
        event.currentTarget,
        formIssues(result.error.issues).map((issue) => ({
          ...issue,
          path:
            issue.path[0] === 'captureDate' || issue.path[0] === 'capturedAt'
              ? ['date']
              : issue.path[0] === 'location'
                ? [issue.path[1] ?? 'latitude']
                : issue.path,
        })),
      );
      setFieldErrors(marked);
      const count = Object.keys(marked).length;
      setError(
        count > 1
          ? `Corrige los ${count} campos marcados en rojo antes de guardar.`
          : 'Corrige el campo marcado en rojo antes de guardar.',
      );
      return;
    }
    setError('');
    onSubmit({
      changes: result.data,
      usedTags: tags.filter(
        ({ id }) => !currentTags.some((tag) => tag.id === id),
      ),
    });
  }

  const preview = capturePreview(item, capture);
  return (
    <form
      className={styles.form}
      data-metadata-editor
      noValidate
      onSubmit={submit}
    >
      <div className={styles.sections}>
        <fieldset>
          <legend>Información</legend>
          <label>
            Título
            <input
              name="title"
              aria-invalid={Boolean(fieldErrors.title)}
              maxLength={255}
              placeholder={item.originalName}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          {fieldErrors.title && <Feedback error>{fieldErrors.title}</Feedback>}
          <label>
            Descripción
            <textarea
              name="description"
              aria-invalid={Boolean(fieldErrors.description)}
              maxLength={2048}
              rows={3}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          {fieldErrors.description && (
            <Feedback error>{fieldErrors.description}</Feedback>
          )}
          <Switch
            label="Favorita"
            checked={favorite}
            onChange={(event) => setFavorite(event.target.checked)}
          />
        </fieldset>
        <fieldset>
          <legend>Fecha de captura</legend>
          <FieldHelp
            label="precisión de la fecha"
            text="Si solo recuerdas el año o el mes, elige esa precisión para guardar lo que sabes. Fecha original recupera la fecha del archivo. Deja la fecha vacía para quitarla."
          />
          <div className={styles.row}>
            <label>
              Precisión
              <select
                value={capture.precision}
                onChange={(event) => {
                  const precision = event.target.value as Precision;
                  const date =
                    precision === 'year'
                      ? capture.date.slice(0, 4)
                      : precision === 'month'
                        ? capture.date.slice(0, 7)
                        : /^\d{4}-\d{2}-\d{2}$/.test(capture.date)
                          ? capture.date
                          : '';
                  setCapture({ ...capture, precision, date });
                }}
              >
                <option value="year">Año</option>
                <option value="month">Mes</option>
                <option value="day">Día</option>
                <option value="datetime">Día y hora</option>
                <option value="original">Fecha original del archivo</option>
              </select>
            </label>
            {capture.precision !== 'original' && (
              <label>
                {capture.precision === 'year'
                  ? 'Año'
                  : capture.precision === 'month'
                    ? 'Mes'
                    : 'Fecha'}
                <input
                  name="date"
                  aria-invalid={Boolean(fieldErrors.date)}
                  key={capture.precision}
                  type={
                    capture.precision === 'year'
                      ? 'text'
                      : capture.precision === 'month'
                        ? 'month'
                        : 'date'
                  }
                  inputMode={
                    capture.precision === 'year' ? 'numeric' : undefined
                  }
                  maxLength={capture.precision === 'year' ? 4 : undefined}
                  placeholder={
                    capture.precision === 'year'
                      ? '1998'
                      : capture.precision === 'month'
                        ? '2005-08'
                        : undefined
                  }
                  value={capture.date}
                  onChange={(event) =>
                    setCapture({ ...capture, date: event.target.value })
                  }
                />
              </label>
            )}
            {capture.precision === 'datetime' && (
              <label>
                Hora
                <input
                  name="time"
                  type="time"
                  aria-invalid={Boolean(fieldErrors.time)}
                  value={capture.time}
                  onChange={(event) =>
                    setCapture({ ...capture, time: event.target.value })
                  }
                />
              </label>
            )}
          </div>
          {preview && <small className={styles.hint}>{preview}</small>}
          {(fieldErrors.date || fieldErrors.time) && (
            <Feedback error>{fieldErrors.date ?? fieldErrors.time}</Feedback>
          )}
        </fieldset>
        <fieldset>
          <legend>Ubicación</legend>
          {!place ? (
            <Feedback>Cargando coordenadas…</Feedback>
          ) : (
            <>
              {placeFailed && (
                <Feedback error>
                  No se pudo leer la ubicación actual. Puedes introducir las
                  coordenadas.
                </Feedback>
              )}
              <div className={styles.row}>
                <label>
                  Latitud
                  <input
                    name="latitude"
                    type="number"
                    aria-invalid={Boolean(fieldErrors.latitude)}
                    min={-90}
                    max={90}
                    step="any"
                    value={coordinates.latitude}
                    onChange={(event) =>
                      setCoordinates({
                        ...coordinates,
                        latitude: event.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  Longitud
                  <input
                    name="longitude"
                    type="number"
                    aria-invalid={Boolean(fieldErrors.longitude)}
                    min={-180}
                    max={180}
                    step="any"
                    value={coordinates.longitude}
                    onChange={(event) =>
                      setCoordinates({
                        ...coordinates,
                        longitude: event.target.value,
                      })
                    }
                  />
                </label>
              </div>
              {(coordinates.latitude || coordinates.longitude) && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    setCoordinates({ latitude: '', longitude: '' })
                  }
                >
                  Quitar ubicación
                </Button>
              )}
              {(fieldErrors.latitude || fieldErrors.longitude) && (
                <Feedback error>
                  {fieldErrors.latitude ?? fieldErrors.longitude}
                </Feedback>
              )}
            </>
          )}
        </fieldset>
        <TagPicker selected={tags} onChange={setTags} />
        {albums.length > 0 && (
          <div>
            <strong>Álbumes</strong>
            <ul>
              {albums.map(({ id, name }) => (
                <li key={id}>
                  <Link to={`/library?album=${id}`}>{name}</Link>
                </li>
              ))}
            </ul>
            <small className={styles.hint}>
              Añade el archivo a otros álbumes desde Organización.
            </small>
          </div>
        )}
      </div>
      {error && <Feedback error>{error}</Feedback>}
      <ActionBar>
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={onCancel}
        >
          Cancelar
        </Button>
        <Button type="submit" disabled={busy || blocked || !place}>
          Guardar cambios
        </Button>
      </ActionBar>
    </form>
  );
}
