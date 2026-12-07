import type { MediaTimeline } from '@photos/shared';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../core/Button';
import { Dialog } from '../../core/Dialog';
import { Icon } from '../../core/Icon';
import type { GalleryDensity } from './MediaGrid';
import { MediaImage } from './MediaImage';
import styles from './TimelineNavigation.module.css';

export type TimelineView = 'years' | 'months' | 'photos';
type Month = MediaTimeline['months'][number];
const fullMonth = new Intl.DateTimeFormat('es', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const monthName = new Intl.DateTimeFormat('es', {
  month: 'long',
  timeZone: 'UTC',
});
const shortMonth = new Intl.DateTimeFormat('es', {
  month: 'short',
  timeZone: 'UTC',
});
const formatNumber = new Intl.NumberFormat('es');
const monthDate = (period: string) => new Date(`${period}-01T00:00:00Z`);

export function periodLabel(period?: string) {
  if (!period) return 'Todos los periodos';
  if (period.length === 4) return `${period} · Mes desconocido`;
  return period === 'unknown'
    ? 'Sin fecha conocida'
    : fullMonth.format(monthDate(period));
}

const labelMonth = (period: string, format = monthName) =>
  period.length === 4 ? 'Mes desconocido' : format.format(monthDate(period));

export function timelineYears(months: Month[]) {
  const years = new Map<
    string,
    { year: string; count: number; coverId: string | null; months: Month[] }
  >();
  for (const month of [...months].sort((left, right) =>
    right.period.localeCompare(left.period),
  )) {
    const year = month.period.slice(0, 4);
    const entry = years.get(year) ?? {
      year,
      count: 0,
      coverId: null,
      months: [],
    };
    entry.count += month.count;
    entry.coverId ??= month.coverId;
    entry.months.push(month);
    years.set(year, entry);
  }
  return [...years.values()];
}

type Year = ReturnType<typeof timelineYears>[number];

export function TimelineControls({
  view,
  setView,
  density,
  setDensity,
  active,
  years,
  undated,
  onPeriod,
}: {
  view: TimelineView;
  setView(view: TimelineView): void;
  density: GalleryDensity;
  setDensity(density: GalleryDensity): void;
  active?: string;
  years: Year[];
  undated: number;
  onPeriod(period: string): void;
}) {
  const [picker, setPicker] = useState(false);
  const viewLabels = {
    years: 'Años',
    months: 'Meses',
    photos: 'Fotos',
  } as const;
  const modes = ['years', 'months', 'photos'] as const;
  return (
    <div className={styles.controls}>
      <fieldset className={styles.segment}>
        <legend className="sr-only">Vista de la galería</legend>
        {modes.map((mode) => (
          <button
            type="button"
            key={mode}
            aria-pressed={view === mode}
            onClick={() => setView(mode)}
          >
            {viewLabels[mode]}
          </button>
        ))}
      </fieldset>
      {view === 'photos' && (
        <label className={styles.density}>
          <span>Densidad</span>
          <select
            value={density}
            onChange={(event) =>
              setDensity(event.currentTarget.value as GalleryDensity)
            }
          >
            <option value="compact">Compacta</option>
            <option value="normal">Normal</option>
            <option value="spacious">Amplia</option>
          </select>
        </label>
      )}
      <div className={styles.mobile} hidden={!years.length && !undated}>
        <Button
          type="button"
          variant="secondary"
          onClick={() => setPicker(true)}
        >
          <span className={styles.current}>{periodLabel(active)}</span>
          <span className="sr-only">, elegir periodo</span>
        </Button>
      </div>
      {picker && (
        <TimelinePicker
          years={years}
          undated={undated}
          active={active}
          onClose={() => setPicker(false)}
          onPeriod={(period) => {
            setPicker(false);
            onPeriod(period);
          }}
        />
      )}
    </div>
  );
}

function TimelinePicker({
  years,
  undated,
  active,
  onClose,
  onPeriod,
}: {
  years: Year[];
  undated: number;
  active?: string;
  onClose(): void;
  onPeriod(period: string): void;
}) {
  const [year, setYear] = useState(
    active === 'unknown'
      ? 'unknown'
      : (years.find((item) => item.year === active?.slice(0, 4))?.year ??
          years[0]?.year ??
          'unknown'),
  );
  const available = years.find((item) => item.year === year)?.months ?? [];
  const [period, setPeriod] = useState(active ?? '');
  const month =
    available.find((item) => item.period === period)?.period ??
    available[0]?.period;
  return (
    <Dialog title="Ir a un periodo" sheet onClose={onClose}>
      <form
        className={styles.picker}
        onSubmit={(event) => {
          event.preventDefault();
          if (year === 'unknown' && undated) onPeriod('unknown');
          else if (month) onPeriod(month);
        }}
      >
        <label>
          Año
          <select
            value={year}
            onChange={(event) => setYear(event.currentTarget.value)}
          >
            {years.map((item) => (
              <option key={item.year} value={item.year}>
                {item.year}
              </option>
            ))}
            {!!undated && <option value="unknown">Sin fecha conocida</option>}
          </select>
        </label>
        {month && (
          <label>
            Mes
            <select
              value={month}
              onChange={(event) => setPeriod(event.currentTarget.value)}
            >
              {available.map((item) => (
                <option key={item.period} value={item.period}>
                  {labelMonth(item.period)}
                </option>
              ))}
            </select>
          </label>
        )}
        <Button type="submit">Ir al periodo</Button>
      </form>
    </Dialog>
  );
}

export function TimelineRail({
  years,
  periods,
  active,
  onPeriod,
}: {
  years: Year[];
  periods: string[];
  active?: string;
  onPeriod(period: string): void;
}) {
  const rail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = rail.current;
    const button = list?.querySelector('[aria-current="date"]');
    if (!active || !periods.length || !list || !button) return;
    const item = button.getBoundingClientRect();
    const viewport = list.getBoundingClientRect();
    if (item.top < viewport.top) list.scrollTop += item.top - viewport.top;
    if (item.bottom > viewport.bottom)
      list.scrollTop += item.bottom - viewport.bottom;
  }, [active, periods.length]);
  if (!periods.length) return null;
  return (
    <nav aria-label="Cronología" className={styles.rail}>
      {periods.length > 1 && (
        <TimelineScrubber
          key={active}
          periods={periods}
          active={active}
          onPeriod={onPeriod}
        />
      )}
      <div ref={rail} className={styles.years}>
        {years.map(({ year, months }) => {
          const expanded = active?.slice(0, 4) === year;
          const latest = months[0];
          return (
            <div key={year}>
              <button
                type="button"
                aria-expanded={Boolean(expanded)}
                onClick={() => latest && onPeriod(latest.period)}
              >
                {year}
              </button>
              {expanded &&
                months.map(({ period }) => (
                  <button
                    type="button"
                    key={period}
                    className={styles.railMonth}
                    aria-label={periodLabel(period)}
                    aria-current={active === period ? 'date' : undefined}
                    onClick={() => onPeriod(period)}
                  >
                    {labelMonth(period, shortMonth)}
                  </button>
                ))}
            </div>
          );
        })}
        {periods.includes('unknown') && (
          <button
            type="button"
            aria-current={active === 'unknown' ? 'date' : undefined}
            onClick={() => onPeriod('unknown')}
          >
            Sin fecha
          </button>
        )}
      </div>
    </nav>
  );
}

function TimelineScrubber({
  periods,
  active,
  onPeriod,
}: {
  periods: string[];
  active?: string;
  onPeriod(period: string): void;
}) {
  const [index, setIndex] = useState(
    Math.max(0, periods.indexOf(active ?? '')),
  );
  const period = periods[index];
  const jump = () => {
    if (period && period !== active) onPeriod(period);
  };
  return (
    <div className={styles.scrubber}>
      <input
        type="range"
        min={0}
        max={periods.length - 1}
        value={index}
        aria-label="Desplazamiento rápido por periodos"
        aria-valuetext={periodLabel(period)}
        onChange={(event) => setIndex(event.currentTarget.valueAsNumber)}
        onPointerUp={jump}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            jump();
          }
        }}
      />
      <span>
        {period && period !== 'unknown'
          ? `${labelMonth(period, shortMonth)} ${period.slice(0, 4)}`
          : 'Sin fecha'}
      </span>
    </div>
  );
}

export function TimelineOverview({
  years,
  year,
  view,
  undated,
  onYear,
  onPeriod,
}: {
  years: Year[];
  year?: string;
  view: 'years' | 'months';
  undated: number;
  onYear(year: string): void;
  onPeriod(period: string): void;
}) {
  const current = years.find((item) => item.year === year) ?? years[0];
  return (
    <>
      {view === 'months' && current && (
        <label className={styles.yearSelect}>
          Año
          <select
            value={current.year}
            onChange={(event) => onYear(event.currentTarget.value)}
          >
            {years.map((item) => (
              <option value={item.year} key={item.year}>
                {item.year}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className={styles.covers}>
        {view === 'years'
          ? years.map((item) => (
              <PeriodCover
                key={item.year}
                title={item.year}
                count={item.count}
                coverId={item.coverId}
                onClick={() => onYear(item.year)}
              />
            ))
          : current?.months.map((item) => (
              <PeriodCover
                key={item.period}
                title={labelMonth(item.period)}
                count={item.count}
                coverId={item.coverId}
                onClick={() => onPeriod(item.period)}
              />
            ))}
        {!!undated && view === 'years' && (
          <PeriodCover
            title="Sin fecha conocida"
            count={undated}
            coverId={null}
            onClick={() => onPeriod('unknown')}
          />
        )}
      </div>
    </>
  );
}

function PeriodCover({
  title,
  count,
  coverId,
  onClick,
}: {
  title: string;
  count: number;
  coverId: string | null;
  onClick(): void;
}) {
  const countLabel = `${formatNumber.format(count)} ${count === 1 ? 'elemento' : 'elementos'}`;
  return (
    <button
      type="button"
      className={styles.cover}
      onClick={onClick}
      aria-label={`${title}, ${countLabel}`}
    >
      <span className={styles.coverImage}>
        {coverId ? (
          <MediaImage id={coverId} kind="thumbnail" alt="" lazy />
        ) : (
          <Icon name="photos" />
        )}
      </span>
      <strong>{title}</strong>
      <span>{countLabel}</span>
    </button>
  );
}
