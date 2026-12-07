import { type MediaSearch, mediaSearchSchema } from '@photos/shared';
import { type FormEvent, useId, useState } from 'react';
import { Button } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import styles from './LibraryPage.module.css';

export function MediaSearchForm({
  initial = {},
  onSearch,
}: {
  initial?: MediaSearch;
  onSearch(search: MediaSearch): void;
}) {
  const [error, setError] = useState('');
  const errorId = useId();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(
      [...new FormData(event.currentTarget)].filter(
        ([, value]) => value !== '',
      ),
    );
    const result = mediaSearchSchema.safeParse(data);
    if (!result.success) {
      setError('Revisa los filtros y el orden de las fechas.');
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
      <details
        open={Boolean(
          initial.kind ||
            initial.from ||
            initial.to ||
            initial.camera ||
            initial.device ||
            initial.location,
        )}
      >
        <summary>Más filtros</summary>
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
      </details>
      {error && (
        <Feedback id={errorId} error>
          {error}
        </Feedback>
      )}
      <div className={styles.actions}>
        <Button type="submit">Buscar</Button>
        <Button type="reset" variant="subtle">
          Limpiar filtros
        </Button>
      </div>
    </form>
  );
}
