import type { MediaItem } from '@photos/shared';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { galleryRows } from './galleryRows';
import { MediaCard } from './MediaCard';
import styles from './MediaGrid.module.css';

const unknown = 'unknown';
export const galleryDensities = { compact: 140, normal: 200, spacious: 260 };
export type GalleryDensity = keyof typeof galleryDensities;
const monthFormat = new Intl.DateTimeFormat('es', {
  year: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});

export function groupByMonth(items: readonly MediaItem[]) {
  const groups = new Map<string, MediaItem[]>();
  for (const item of items) {
    const month =
      (item.partialCapture?.value ?? item.localTime ?? item.capturedAt)?.slice(
        0,
        7,
      ) ?? unknown;
    const bucket = groups.get(month) ?? [];
    bucket.push(item);
    groups.set(month, bucket);
  }
  return [...groups].sort(([left], [right]) =>
    left === unknown ? 1 : right === unknown ? -1 : right.localeCompare(left),
  );
}

export function MediaGrid({
  groups,
  ids,
  selecting,
  selected,
  disabled,
  onSelect,
  density = 'normal',
}: {
  groups: ReturnType<typeof groupByMonth>;
  ids: string[];
  selecting: boolean;
  selected: string[];
  disabled: boolean;
  onSelect(id: string, range: boolean): void;
  density?: GalleryDensity;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(950);
  useEffect(() => {
    const node = root.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      if (node.clientWidth) setWidth(node.clientWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={root} className={styles.timeline} data-density={density}>
      {groups.map(([month, items]) => {
        const dated = items.filter(
          (item) => item.partialCapture?.precision !== 'month',
        );
        const monthOnly = items.filter(
          (item) => item.partialCapture?.precision === 'month',
        );
        return (
          <section
            key={month}
            className={styles.section}
            aria-labelledby={`library-month-${month}`}
          >
            <h2 id={`library-month-${month}`} data-period={month} tabIndex={-1}>
              {month === unknown
                ? 'Sin fecha conocida'
                : month.length === 4
                  ? `${month} · Mes desconocido`
                  : monthFormat.format(new Date(`${month}-01T00:00:00Z`))}
            </h2>
            {[dated, monthOnly].map(
              (bucket, index) =>
                bucket.length > 0 && (
                  <div
                    key={index === 0 ? 'dated' : 'month-only'}
                    className={styles.grid}
                  >
                    {index === 1 && <h3>Día desconocido</h3>}
                    {galleryRows(bucket, width, galleryDensities[density]).map(
                      ({ items: row, height }) => (
                        <div
                          key={row[0]?.item.id}
                          className={styles.row}
                          style={
                            { '--row-height': `${height}px` } as CSSProperties
                          }
                        >
                          {row.map(({ item, width }) => (
                            <div
                              key={item.id}
                              className={styles.tile}
                              style={
                                {
                                  '--tile-width': `${width}px`,
                                } as CSSProperties
                              }
                              data-selected={
                                selected.includes(item.id) || undefined
                              }
                            >
                              <MediaCard
                                item={item}
                                ids={ids}
                                selecting={selecting}
                                checked={selected.includes(item.id)}
                                disabled={disabled}
                                onSelect={(range) => onSelect(item.id, range)}
                              />
                            </div>
                          ))}
                        </div>
                      ),
                    )}
                  </div>
                ),
            )}
          </section>
        );
      })}
    </div>
  );
}
