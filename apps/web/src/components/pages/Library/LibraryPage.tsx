import type { MediaItem, MediaView } from '@photos/shared';
import { useState } from 'react';
import { android, api, errorMessage } from '../../../services/api';
import { Button, ButtonLink } from '../../core/Button';
import { Feedback } from '../../core/Feedback';
import { PageHeading } from '../../core/PageHeading';
import styles from './LibraryPage.module.css';
import { LibraryUpload } from './LibraryUpload';
import { MediaCard } from './MediaCard';
import { useMediaCatalog } from './useMediaCatalog';

const unknown = 'unknown';
const monthFormat = new Intl.DateTimeFormat('es', {
  year: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});

function groupByMonth(items: MediaItem[]) {
  const groups = new Map<string, MediaItem[]>();
  for (const item of items) {
    const month = (item.localTime ?? item.capturedAt)?.slice(0, 7) ?? unknown;
    const bucket = groups.get(month) ?? [];
    bucket.push(item);
    groups.set(month, bucket);
  }
  return [...groups].sort(([left], [right]) =>
    left === unknown ? 1 : right === unknown ? -1 : right.localeCompare(left),
  );
}

function monthLabel(month: string) {
  return month === unknown
    ? 'Fecha desconocida'
    : monthFormat.format(new Date(`${month}-01T00:00:00Z`));
}

export function LibraryPage() {
  const [view, setView] = useState<MediaView>('library');
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [selectionError, setSelectionError] = useState('');
  const { page, error, loadingMore, refresh, loadMore } = useMediaCatalog(view);
  const groups = groupByMonth(page?.items ?? []);
  const ids = groups.flatMap(([, items]) => items.map((item) => item.id));
  async function moveSelection() {
    setBusy(true);
    setSelectionError('');
    const failed: string[] = [];
    for (const id of selected) {
      try {
        await api.editMedia(id, { trashed: view !== 'trash' });
      } catch (problem) {
        failed.push(id);
        setSelectionError(errorMessage(problem));
      }
    }
    setSelected(failed);
    setBusy(false);
    refresh();
  }
  function downloadSelection() {
    for (const item of page?.items ?? []) {
      if (!selected.includes(item.id)) continue;
      const link = document.createElement('a');
      link.href = api.mediaUrl(item.id, 'original');
      link.download = item.originalName;
      document.body.append(link);
      link.click();
      link.remove();
    }
  }
  return (
    <>
      <PageHeading
        title="Biblioteca"
        actions={
          <>
            <ButtonLink to="/library/manage" variant="secondary">
              Administrar
            </ButtonLink>
            <Button variant="secondary" onClick={refresh} disabled={busy}>
              Actualizar
            </Button>
          </>
        }
      />
      <LibraryUpload onImported={refresh} />
      <div className={styles.toolbar}>
        <label htmlFor="library-view">Mostrar</label>
        <select
          id="library-view"
          value={view}
          disabled={busy}
          onChange={(event) => {
            setSelected([]);
            setSelectionError('');
            setView(event.currentTarget.value as MediaView);
          }}
        >
          <option value="library">Biblioteca</option>
          <option value="favorites">Favoritos</option>
          <option value="archive">Archivo</option>
          <option value="trash">Papelera</option>
        </select>
        {!!ids.length && (
          <Button
            variant="secondary"
            aria-pressed={selecting}
            disabled={busy}
            onClick={() => {
              setSelecting(!selecting);
              setSelected([]);
            }}
          >
            {selecting ? 'Dejar de seleccionar' : 'Seleccionar'}
          </Button>
        )}
        {selected.length > 0 && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => void moveSelection()}
          >
            {view === 'trash'
              ? 'Restaurar selección'
              : 'Mover selección a la papelera'}
          </Button>
        )}
        {selected.length > 0 && !android && (
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={downloadSelection}
          >
            Descargar selección
          </Button>
        )}
      </div>
      {selectionError && <Feedback error>{selectionError}</Feedback>}
      {groups.length > 1 && (
        <div className={styles.toolbar}>
          <label htmlFor="library-month">Ir a un mes</label>
          <select
            id="library-month"
            defaultValue=""
            onChange={(event) => {
              document
                .getElementById(`library-month-${event.currentTarget.value}`)
                ?.scrollIntoView({ block: 'start' });
            }}
          >
            <option value="" disabled>
              Seleccionar
            </option>
            {groups.map(([month]) => (
              <option value={month} key={month}>
                {monthLabel(month)}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className={styles.group}>
        {error && <Feedback error>{error}</Feedback>}
        {!page && !error && <Feedback>Cargando biblioteca…</Feedback>}
        {page && page.items.length === 0 && (
          <Feedback>Aún no hay fotos ni vídeos.</Feedback>
        )}
      </div>
      {groups.map(([month, items]) => (
        <section
          key={month}
          className={styles.group}
          id={`library-month-${month}`}
        >
          <h2>{monthLabel(month)}</h2>
          <div className={styles.grid}>
            {items.map((item) => (
              <div key={item.id}>
                {selecting && (
                  <label className={styles.selection}>
                    <input
                      type="checkbox"
                      checked={selected.includes(item.id)}
                      disabled={busy}
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setSelected((value) =>
                          checked
                            ? [...value, item.id]
                            : value.filter((id) => id !== item.id),
                        );
                      }}
                    />
                    Seleccionar {item.title ?? item.originalName}
                  </label>
                )}
                <MediaCard item={item} ids={ids} />
              </div>
            ))}
          </div>
        </section>
      ))}
      {page?.nextCursor && (
        <div className={styles.actions}>
          <Button
            variant="secondary"
            onClick={() => void loadMore()}
            disabled={loadingMore}
          >
            {loadingMore ? 'Cargando…' : 'Cargar más'}
          </Button>
        </div>
      )}
    </>
  );
}
