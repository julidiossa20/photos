import type {
  DocumentDateCriterion,
  DocumentItem,
  DocumentPage,
  DocumentPeriods,
} from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Icon } from '@photos/ui/Icon';
import { useEffect, useRef, useState } from 'react';
import { countLabel, periodCount, periodLabel } from './chronology';
import { type CardProps, DocumentCard } from './DocumentCard';
import { DocumentTable } from './DocumentTable';
import type { Density, Layout } from './preferences';

type Row = Omit<CardProps, 'criterion' | 'selecting'>;
type PeriodItem = DocumentPage['items'][number];
export const selectionLimit = 100;

function groupByPeriod(items: PeriodItem[]) {
  const groups: { period: string; items: PeriodItem[] }[] = [];
  for (const item of items) {
    const period = item.period ?? 'none';
    const last = groups.at(-1);
    if (last?.period === period) last.items.push(item);
    else groups.push({ period, items: [item] });
  }
  return groups;
}

function Items({
  items,
  row,
  layout,
  density,
  criterion,
  selecting,
  order,
  setOrder,
  sortable,
}: {
  items: DocumentItem[];
  row: (item: DocumentItem) => Row;
  layout: Layout;
  density: Density;
  criterion: DocumentDateCriterion;
  selecting: boolean;
  order: string;
  setOrder: (order: string) => void;
  sortable: boolean;
}) {
  if (layout === 'list')
    return (
      <DocumentTable
        rows={items.map(row)}
        order={order}
        setOrder={setOrder}
        sortable={sortable}
        criterion={criterion}
        selecting={selecting}
      />
    );
  return (
    <ul className={`documents-items documents-grid density-${density}`}>
      {items.map((item) => (
        <DocumentCard
          key={item.id}
          {...row(item)}
          criterion={criterion}
          selecting={selecting}
        />
      ))}
    </ul>
  );
}

/**
 * Catalog results. The chronological order groups by month with sticky
 * headers and keeps loading while the reader scrolls; other orders show one
 * flat list.
 */
export function DocumentCollection({
  items,
  grouped,
  periods,
  criterion,
  layout,
  density,
  selecting,
  selected,
  setSelected,
  row,
  order,
  setOrder,
  sortable,
  hasMore,
  loadMore,
  loadingMore,
  onActive,
}: {
  items: PeriodItem[];
  grouped: boolean;
  periods: DocumentPeriods | undefined;
  criterion: DocumentDateCriterion;
  layout: Layout;
  density: Density;
  selecting: boolean;
  selected: string[];
  setSelected: (update: (current: string[]) => string[]) => void;
  row: (item: DocumentItem) => Row;
  order: string;
  setOrder: (order: string) => void;
  sortable: boolean;
  hasMore: boolean;
  loadMore: () => void;
  loadingMore: boolean;
  onActive: (period: string | undefined) => void;
}) {
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const sentinel = useRef<HTMLDivElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const groups = grouped ? groupByPeriod(items) : [];
  const first = groups[0]?.period;
  useEffect(() => {
    const target = sentinel.current;
    if (!hasMore || !target || typeof IntersectionObserver === 'undefined')
      return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMore();
      },
      { rootMargin: '900px 0px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMore, loadMore]);
  useEffect(() => {
    if (!grouped) {
      onActive(undefined);
      return;
    }
    let frame = 0;
    // The active month is the last header that already passed the top of the viewport.
    const update = () => {
      frame = 0;
      const headers =
        container.current?.querySelectorAll<HTMLElement>('[data-period]') ?? [];
      let active = first;
      for (const header of headers) {
        if (header.getBoundingClientRect().top > 140) break;
        active = header.dataset.period;
      }
      onActive(active);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    return () => {
      window.removeEventListener('scroll', schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [grouped, first, onActive]);
  const shared = {
    row,
    layout,
    density,
    criterion,
    selecting,
    order,
    setOrder,
    sortable,
  };
  function selectGroup(list: DocumentItem[], checked: boolean) {
    const ids = list.filter((item) => item.canOrganize).map(({ id }) => id);
    setSelected((current) =>
      checked
        ? [...current, ...ids.filter((id) => !current.includes(id))].slice(
            0,
            selectionLimit,
          )
        : current.filter((id) => !ids.includes(id)),
    );
  }
  return (
    <div ref={container} className="documents-collection">
      {grouped ? (
        groups.map((group) => {
          const closed = collapsed.includes(group.period);
          const total = periodCount(periods, group.period);
          const selectable = group.items.filter((item) => item.canOrganize);
          const all =
            selectable.length > 0 &&
            selectable.every((item) => selected.includes(item.id));
          const title = periodLabel(group.period, criterion);
          return (
            <section
              key={group.period}
              className="documents-group"
              aria-label={title}
            >
              <header className="documents-group-header">
                <h3 data-period={group.period} id={`period-${group.period}`}>
                  <button
                    type="button"
                    aria-expanded={!closed}
                    onClick={() =>
                      setCollapsed((current) =>
                        closed
                          ? current.filter((key) => key !== group.period)
                          : [...current, group.period],
                      )
                    }
                  >
                    <Icon name={closed ? 'next' : 'down'} />
                    {title}
                  </button>
                  <small>{countLabel(total ?? group.items.length)}</small>
                </h3>
                {selecting && selectable.length > 0 && (
                  <label className="documents-group-select">
                    <input
                      type="checkbox"
                      checked={all}
                      onChange={(event) =>
                        selectGroup(group.items, event.target.checked)
                      }
                    />
                    Seleccionar grupo
                  </label>
                )}
              </header>
              {!closed && <Items items={group.items} {...shared} />}
            </section>
          );
        })
      ) : (
        <Items items={items} {...shared} />
      )}
      {hasMore && (
        <div ref={sentinel} className="documents-more">
          <Button variant="secondary" disabled={loadingMore} onClick={loadMore}>
            {loadingMore ? 'Cargando documentos…' : 'Cargar más documentos'}
          </Button>
        </div>
      )}
    </div>
  );
}
