import type { MediaItem } from '@photos/shared';
import { Button } from '../../core/Button';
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
  const { page, error, loadingMore, refresh, loadMore } = useMediaCatalog();
  const groups = groupByMonth(page?.items ?? []);
  const ids = groups.flatMap(([, items]) => items.map((item) => item.id));
  return (
    <>
      <PageHeading
        title="Biblioteca"
        actions={
          <Button variant="secondary" onClick={refresh}>
            Actualizar
          </Button>
        }
      />
      <LibraryUpload onImported={refresh} />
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
              <MediaCard item={item} ids={ids} key={item.id} />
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
