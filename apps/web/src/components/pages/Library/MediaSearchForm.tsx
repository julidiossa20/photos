import {
  formIssues,
  type MediaSearch,
  mediaSearchSchema,
} from '@photos/shared';
import { type FormEvent, useId, useState } from 'react';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import styles from './LibraryPage.module.css';
import { needLabels, reviewLabels } from './review-labels';
import { SearchReferenceSelect } from './SearchReferenceSelect';

const numericFilters = [
  {
    field: 'minWidth',
    label: 'Ancho mínimo (px)',
    min: 1,
    max: 100_000,
    step: 1,
  },
  {
    field: 'minHeight',
    label: 'Alto mínimo (px)',
    min: 1,
    max: 100_000,
    step: 1,
  },
  {
    field: 'minDuration',
    label: 'Duración mínima (s)',
    min: 0,
    max: 2_678_400,
    step: 'any',
  },
  {
    field: 'maxDuration',
    label: 'Duración máxima (s)',
    min: 0,
    max: 2_678_400,
    step: 'any',
  },
] as const;

export function MediaSearchForm({
  initial = {},
  onSearch,
  editingRules = false,
  organizationFilters = true,
  busy = false,
}: {
  initial?: MediaSearch;
  onSearch(search: MediaSearch): void;
  editingRules?: boolean;
  organizationFilters?: boolean;
  busy?: boolean;
}) {
  const [error, setError] = useState('');
  const [reset, setReset] = useState(0);
  const errorId = useId();
  const advanced = Object.keys(initial).some((key) => key !== 'q');
  const [referencesActive, setReferencesActive] = useState(advanced);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(
      [...new FormData(event.currentTarget)].filter(
        ([, value]) => value !== '',
      ),
    );
    const result = mediaSearchSchema.safeParse(data);
    if (!result.success) {
      const issue = formIssues(result.error.issues)[0];
      const control =
        typeof issue?.path[0] === 'string'
          ? event.currentTarget.elements.namedItem(issue.path[0])
          : null;
      const label =
        control instanceof HTMLInputElement ||
        control instanceof HTMLSelectElement
          ? control.labels?.[0]?.textContent?.trim()
          : '';
      if (control instanceof HTMLElement) control.focus();
      setError(
        issue && label
          ? `Corrige el filtro «${label}»: ${issue.message}`
          : 'Corrige los filtros: «Desde» no puede ser posterior a «Hasta» y la duración mínima no puede superar la máxima.',
      );
      return;
    }
    if (editingRules && !Object.keys(result.data).length) {
      setError('Añade al menos un filtro para guardar las reglas.');
      return;
    }
    setError('');
    onSearch(result.data);
  }
  return (
    <form
      className={styles.search}
      onSubmit={submit}
      onReset={() => {
        setError('');
        setReset((value) => value + 1);
        onSearch({});
      }}
    >
      <label>
        Buscar por nombre, título o descripción
        <input
          type="search"
          name="q"
          maxLength={120}
          defaultValue={initial.q}
        />
      </label>
      {editingRules && initial.area && (
        <label>
          <input
            type="checkbox"
            name="area"
            value={initial.area}
            defaultChecked
          />
          Limitar a la zona del mapa guardada
        </label>
      )}
      <details
        open={advanced}
        onToggle={(event) => {
          if (event.currentTarget.open) setReferencesActive(true);
        }}
      >
        <summary>Más filtros</summary>
        <fieldset className={styles.searchFilterGroup}>
          <legend>Fecha y tipo de recuerdo</legend>
          <div className={styles.searchFilters}>
            <label>
              Tipo
              <select name="kind" defaultValue={initial.kind ?? ''}>
                <option value="">Todos</option>
                <option value="photo">Fotos</option>
                <option value="video">Vídeos</option>
              </select>
            </label>
            <label>
              Captura desde
              <input
                type="date"
                name="from"
                defaultValue={initial.from}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? errorId : undefined}
              />
            </label>
            <label>
              Captura hasta
              <input
                type="date"
                name="to"
                defaultValue={initial.to}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? errorId : undefined}
              />
            </label>
          </div>
        </fieldset>
        <fieldset className={styles.searchFilterGroup}>
          <legend>Dispositivo y ubicación</legend>
          <div className={styles.searchFilters}>
            <label>
              Cámara
              <input
                type="text"
                name="camera"
                maxLength={80}
                defaultValue={initial.camera}
              />
            </label>
            <label>
              Dispositivo
              <select name="device" defaultValue={initial.device ?? ''}>
                <option value="">Todos</option>
                <option value="ANDROID_PHONE">Android</option>
                <option value="IOS_PHONE">iPhone</option>
              </select>
            </label>
            <label>
              Lugares
              <select name="location" defaultValue={initial.location ?? ''}>
                <option value="">Todos</option>
                <option value="yes">Con ubicación</option>
                <option value="no">Sin ubicación</option>
              </select>
            </label>
          </div>
        </fieldset>
        <fieldset className={styles.searchFilterGroup}>
          <legend>Álbumes, etiquetas e importación</legend>
          <div className={styles.searchFilters}>
            <SearchReferenceSelect
              key={`tag-${reset}`}
              field="tag"
              initial={initial.tag}
              active={referencesActive}
            />
            <SearchReferenceSelect
              key={`album-${reset}`}
              field="inAlbum"
              initial={initial.inAlbum}
              active={referencesActive}
            />
            <label>
              Procedencia
              <select name="origin" defaultValue={initial.origin ?? ''}>
                <option value="">Todas</option>
                <option value="upload">Carga directa</option>
                <option value="takeout">Lote de importación</option>
                <option value="loose">Importación local de archivos</option>
              </select>
            </label>
          </div>
        </fieldset>
        <fieldset className={styles.searchFilterGroup}>
          <legend>Formato, tamaño y duración</legend>
          <div className={styles.searchFilters}>
            <label>
              Formato
              <select name="format" defaultValue={initial.format ?? ''}>
                <option value="">Todos</option>
                <option value="image/jpeg">JPEG</option>
                <option value="image/png">PNG</option>
                <option value="video/mp4">MP4</option>
              </select>
            </label>
            {numericFilters.map(({ field, label, min, max, step }) => (
              <label key={field}>
                {label}
                <input
                  name={field}
                  type="number"
                  min={min}
                  max={max}
                  step={step}
                  defaultValue={initial[field]}
                />
              </label>
            ))}
          </div>
        </fieldset>
        {organizationFilters && (
          <fieldset className={styles.searchFilterGroup}>
            <legend>Organización</legend>
            <div className={styles.searchFilters}>
              <label>
                Estado de revisión
                <select name="review" defaultValue={initial.review ?? ''}>
                  <option value="">Todos</option>
                  {Object.entries(reviewLabels).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Organización
                <select name="need" defaultValue={initial.need ?? ''}>
                  <option value="">Cualquier estado</option>
                  {Object.entries(needLabels).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </fieldset>
        )}
      </details>
      {error && (
        <Feedback id={errorId} error>
          {error}
        </Feedback>
      )}
      <div className={styles.actions}>
        <Button type="submit" disabled={busy}>
          {editingRules ? 'Guardar reglas' : 'Buscar'}
        </Button>
        {!editingRules && (
          <Button type="reset" variant="subtle">
            Limpiar filtros
          </Button>
        )}
      </div>
    </form>
  );
}
