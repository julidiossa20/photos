import {
  formIssues,
  type MediaItem,
  type MediaLocation,
  type MediaTag,
  type MetadataPatch,
  metadataPatchSchema,
  partialCaptureSchema,
} from '@photos/shared';
import { FieldHelp } from '@photos/ui/FieldHelp';
import { showFieldErrors } from '@photos/ui/formFeedback';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { api } from '../../../services/api';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { formatPartialCapture } from './captureDate';
import styles from './MediaViewer.module.css';
import { TagPicker } from './TagPicker';

export const metadataLabels: Record<string, string> = {
  title: 'Título',
  description: 'Descripción',
  captureDate: 'Fecha de captura',
  location: 'Ubicación',
  tags: 'Etiquetas',
};

type Mode = 'keep' | 'set' | 'clear';

function EditField({
  name,
  children,
  current,
}: {
  name: string;
  children: ReactNode;
  current?: string | null;
}) {
  const [mode, setMode] = useState<Mode>('keep');
  return (
    <div>
      <label>
        {metadataLabels[name]}
        {current && (
          <small style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
            Actual: {current}
          </small>
        )}
        <select
          name={`${name}Mode`}
          value={mode}
          onChange={(event) => setMode(event.target.value as Mode)}
        >
          <option value="keep">Sin cambios</option>
          <option value="set">Establecer</option>
          <option value="clear">Quitar</option>
        </select>
      </label>
      {mode === 'set' && children}
    </div>
  );
}

function LocationInputs({ item }: { item?: MediaItem }) {
  const id = item?.hasLocation ? item.id : undefined;
  const [location, setLocation] = useState<MediaLocation | null>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!id) return;
    const request = new AbortController();
    void api.getMediaLocation(id, request.signal).then(
      (value) => {
        if (!request.signal.aborted) setLocation(value);
      },
      () => {
        if (!request.signal.aborted) setFailed(true);
      },
    );
    return () => request.abort();
  }, [id]);

  if (id && location === undefined && !failed)
    return <Feedback>Cargando coordenadas…</Feedback>;
  return (
    <>
      {failed && (
        <Feedback error>
          No se pudo leer la ubicación actual. Puedes introducir las
          coordenadas.
        </Feedback>
      )}
      <input type="hidden" name="altitude" value={location?.altitude ?? ''} />
      <label>
        Latitud
        <input
          name="latitude"
          type="number"
          required
          min={-90}
          max={90}
          step="any"
          defaultValue={location?.latitude}
        />
      </label>
      <label>
        Longitud
        <input
          name="longitude"
          type="number"
          required
          min={-180}
          max={180}
          step="any"
          defaultValue={location?.longitude}
        />
      </label>
    </>
  );
}

const tagActions = {
  add: 'Agregar etiquetas',
  remove: 'Quitar etiquetas',
  replace: 'Reemplazar etiquetas',
  clear: 'Vaciar todas las etiquetas',
};
export type MetadataDraft = {
  changes: MetadataPatch;
  summary: string[];
  usedTags: MediaTag[];
};

export function MetadataEditor({
  item,
  busy,
  blocked = false,
  currentTags = [],
  albums = [],
  tagsOnly = false,
  onCancel,
  onSubmit,
}: {
  item?: MediaItem;
  busy: boolean;
  blocked?: boolean;
  currentTags?: MediaTag[];
  albums?: { id: string; name: string }[];
  tagsOnly?: boolean;
  onCancel(): void;
  onSubmit(draft: MetadataDraft): void;
}) {
  const [precision, setPrecision] = useState(
    item?.partialCapture?.precision ?? 'day',
  );
  const [restore, setRestore] = useState(false);
  const [tagAction, setTagAction] = useState<keyof typeof tagActions | ''>('');
  const [selected, setSelected] = useState<MediaTag[]>([]);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    const data = new FormData(event.currentTarget);
    const input: Record<string, unknown> = {};
    const summary: string[] = [];
    function set(name: string, value: unknown, preview: string) {
      const mode = data.get(`${name}Mode`);
      if (mode === 'set') {
        input[name] = value;
        summary.push(`${metadataLabels[name]}. ${preview}`);
      } else if (mode === 'clear') {
        input[name] = null;
        summary.push(`${metadataLabels[name]}. Quitar el valor`);
      }
    }
    const title = data.get('title');
    const description = data.get('description');
    for (const [name, current, value] of [
      ['title', item?.title, title],
      ['description', item?.description, description],
    ] as const)
      if (
        item &&
        data.get(`${name}Mode`) === 'set' &&
        String(value ?? '').trim() === (current ?? '').trim()
      )
        data.set(`${name}Mode`, 'keep');
    const date = { precision, value: data.get('date') };
    const parsedDate = partialCaptureSchema.safeParse(date);
    set('title', title, String(title));
    set('description', description, String(description));
    if (
      !restore &&
      item &&
      data.get('captureDateMode') === 'set' &&
      !item.partialCapture &&
      (item.localTime ?? item.capturedAt)?.slice(0, 10) === date.value &&
      precision === 'day'
    ) {
      data.set('captureDateMode', 'keep');
    }
    set(
      'captureDate',
      restore ? { precision: 'original' } : date,
      restore
        ? 'Restaurar fecha original'
        : parsedDate.success
          ? formatPartialCapture(parsedDate.data)
          : '',
    );
    const latitude = data.get('latitude');
    const longitude = data.get('longitude');
    set(
      'location',
      {
        latitude: latitude ? Number(latitude) : Number.NaN,
        longitude: longitude ? Number(longitude) : Number.NaN,
        altitude: data.get('altitude') ? Number(data.get('altitude')) : null,
      },
      `${latitude}, ${longitude}`,
    );
    if (tagAction === 'clear') {
      input.tags = { action: 'replace', selection: [] };
      summary.push(tagActions.clear);
    } else if (tagAction) {
      if (!selected.length) {
        setError('Selecciona al menos una etiqueta para esta acción.');
        return;
      }
      input.tags = {
        action: tagAction,
        selection: selected.map(({ id, revision }) => ({ id, revision })),
      };
      summary.push(
        `${tagActions[tagAction]}. ${selected.map(({ name }) => name).join(', ')}`,
      );
    }
    const result = metadataPatchSchema.safeParse(input);
    if (!result.success) {
      setFieldErrors(
        showFieldErrors(
          event.currentTarget,
          formIssues(result.error.issues).map((issue) => ({
            ...issue,
            path:
              issue.path[0] === 'captureDate'
                ? ['date']
                : issue.path[0] === 'location'
                  ? [issue.path[1] ?? 'latitude']
                  : issue.path,
          })),
        ),
      );
      setError(
        Object.keys(input).length
          ? 'Revisa los valores y las etiquetas seleccionadas.'
          : 'Elige al menos un cambio.',
      );
      return;
    }
    setError('');
    onSubmit({
      changes: result.data,
      summary,
      usedTags: tagAction === 'add' || tagAction === 'replace' ? selected : [],
    });
  }

  return (
    <form className={styles.edit} data-metadata-editor onSubmit={submit}>
      {!tagsOnly && (
        <>
          <EditField name="title" current={item?.title}>
            <label>
              Nuevo título
              <input
                name="title"
                aria-invalid={Boolean(fieldErrors.title)}
                required
                maxLength={255}
                defaultValue={item?.title ?? ''}
              />
            </label>
            {fieldErrors.title && (
              <Feedback error>{fieldErrors.title}</Feedback>
            )}
          </EditField>
          <EditField name="description" current={item?.description}>
            <label>
              Nueva descripción
              <textarea
                name="description"
                aria-invalid={Boolean(fieldErrors.description)}
                required
                maxLength={2048}
                rows={3}
                defaultValue={item?.description ?? ''}
              />
            </label>
            {fieldErrors.description && (
              <Feedback error>{fieldErrors.description}</Feedback>
            )}
          </EditField>
          <EditField
            name="captureDate"
            current={
              item?.partialCapture?.value ??
              item?.localTime?.replace('T', ' ') ??
              item?.capturedAt
            }
          >
            <FieldHelp
              label="precisión de la fecha"
              text="Si solo recuerdas el año o el mes, elige esa precisión para guardar lo que sabes. Fecha original recupera la fecha del archivo."
            />
            <label>
              Precisión conocida
              <select
                value={restore ? 'original' : precision}
                onChange={(event) => {
                  const value = event.target.value;
                  setRestore(value === 'original');
                  if (value === 'year' || value === 'month' || value === 'day')
                    setPrecision(value);
                }}
              >
                <option value="year">Año</option>
                <option value="month">Mes</option>
                <option value="day">Día</option>
                <option value="original">Fecha original</option>
              </select>
            </label>
            {!restore && (
              <label>
                {precision === 'year'
                  ? 'Año'
                  : precision === 'month'
                    ? 'Mes y año'
                    : 'Fecha'}
                <input
                  name="date"
                  aria-invalid={Boolean(fieldErrors.date)}
                  key={precision}
                  required
                  type={precision === 'day' ? 'date' : 'text'}
                  inputMode={precision === 'year' ? 'numeric' : undefined}
                  placeholder={
                    precision === 'year'
                      ? '1998'
                      : precision === 'month'
                        ? '2005-08'
                        : undefined
                  }
                  pattern={
                    precision === 'year'
                      ? '[0-9]{4}'
                      : precision === 'month'
                        ? '[0-9]{4}-[0-9]{2}'
                        : undefined
                  }
                  defaultValue={
                    item?.partialCapture?.precision === precision
                      ? item.partialCapture.value
                      : !item?.partialCapture && precision === 'day'
                        ? (item?.localTime ?? item?.capturedAt)?.slice(0, 10)
                        : undefined
                  }
                />
              </label>
            )}
            {fieldErrors.date && <Feedback error>{fieldErrors.date}</Feedback>}
          </EditField>
          <EditField name="location">
            <LocationInputs item={item} />
            {(fieldErrors.latitude || fieldErrors.longitude) && (
              <Feedback error>
                {fieldErrors.latitude ?? fieldErrors.longitude}
              </Feedback>
            )}
          </EditField>
        </>
      )}
      {item && (
        <div>
          {currentTags.length > 0 && (
            <p>
              Etiquetas actuales:{' '}
              {currentTags.map((tag) => tag.name).join(', ')}
            </p>
          )}
          {albums.length > 0 && (
            <p>Álbumes: {albums.map((album) => album.name).join(', ')}</p>
          )}
        </div>
      )}
      <label>
        Etiquetas
        <select
          value={tagAction}
          onChange={(event) => {
            setTagAction(event.target.value as typeof tagAction);
            setSelected(event.target.value === 'replace' ? currentTags : []);
          }}
        >
          <option value="">Sin cambios</option>
          <option value="add">{tagActions.add}</option>
          {!tagsOnly && <option value="remove">{tagActions.remove}</option>}
          {!tagsOnly && <option value="replace">{tagActions.replace}</option>}
          {!tagsOnly && <option value="clear">{tagActions.clear}</option>}
        </select>
      </label>
      {tagAction && tagAction !== 'clear' && (
        <TagPicker selected={selected} onChange={setSelected} />
      )}
      {tagAction === 'replace' && (
        <p>Se conservarán únicamente las etiquetas que selecciones aquí.</p>
      )}
      {tagAction === 'clear' && (
        <p>Se quitarán todas las etiquetas asignadas.</p>
      )}
      {error && <Feedback error>{error}</Feedback>}
      <div className={styles.controls}>
        <Button type="submit" disabled={busy || blocked}>
          {item ? 'Guardar cambios' : 'Revisar cambios'}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={onCancel}
        >
          Cancelar
        </Button>
      </div>
    </form>
  );
}
