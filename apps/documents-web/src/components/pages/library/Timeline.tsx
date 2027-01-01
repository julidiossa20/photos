import type { DocumentDateCriterion, DocumentPeriods } from '@photos/shared';
import { Button } from '@photos/ui/Button';
import { Dialog } from '@photos/ui/Dialog';
import { Icon } from '@photos/ui/Icon';
import { useState } from 'react';
import {
  countLabel,
  monthName,
  timelineYears,
  undatedLabels,
} from './chronology';

/** Years and months as navigable groups; only periods with documents appear. */
export function TimelineOverview({
  level,
  periods,
  criterion,
  year,
  openYear,
  openPeriod,
}: {
  level: 'years' | 'months';
  periods: DocumentPeriods | undefined;
  criterion: DocumentDateCriterion;
  year: string | undefined;
  openYear: (year: string) => void;
  openPeriod: (period: string) => void;
}) {
  const years = timelineYears(periods);
  if (!periods) return <p role="status">Cargando periodos…</p>;
  if (!years.length && !periods.undated)
    return <p role="status">No hay documentos con estos filtros.</p>;
  const undated = periods.undated > 0 && (
    <li>
      <button
        type="button"
        className="documents-period documents-period-undated"
        onClick={() => openPeriod('none')}
      >
        <strong>{undatedLabels[criterion]}</strong>
        <small>{countLabel(periods.undated)}</small>
      </button>
    </li>
  );
  if (level === 'years')
    return (
      <ul className="documents-periods" aria-label="Años con documentos">
        {years.map((entry) => (
          <li key={entry.year}>
            <button
              type="button"
              className="documents-period"
              onClick={() => openYear(entry.year)}
            >
              <strong>{entry.year}</strong>
              <small>
                {countLabel(entry.count)} · {entry.months.length}{' '}
                {entry.months.length === 1 ? 'mes' : 'meses'}
              </small>
            </button>
          </li>
        ))}
        {undated}
      </ul>
    );
  const visible = year ? years.filter((entry) => entry.year === year) : years;
  return (
    <div className="documents-period-years">
      {year && (
        <Button variant="subtle" onClick={() => openYear('')}>
          <Icon name="back" /> Todos los años
        </Button>
      )}
      {visible.map((entry) => (
        <section key={entry.year} aria-labelledby={`year-${entry.year}`}>
          <h3 id={`year-${entry.year}`}>
            {entry.year} <small>{countLabel(entry.count)}</small>
          </h3>
          <ul className="documents-periods">
            {entry.months.map((month) => (
              <li key={month.period}>
                <button
                  type="button"
                  className="documents-period"
                  onClick={() => openPeriod(month.period)}
                >
                  <strong>{monthName(month.period)}</strong>
                  <small>{countLabel(month.count)}</small>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!year && periods.undated > 0 && (
        <ul className="documents-periods">{undated}</ul>
      )}
    </div>
  );
}

function PeriodList({
  periods,
  criterion,
  active,
  jump,
}: {
  periods: DocumentPeriods;
  criterion: DocumentDateCriterion;
  active: string | undefined;
  jump: (period: string) => void;
}) {
  const years = timelineYears(periods);
  const activeYear = active?.slice(0, 4);
  return (
    <ol className="documents-rail-list">
      {years.map((entry) => (
        <li key={entry.year}>
          <button
            type="button"
            aria-current={activeYear === entry.year ? 'true' : undefined}
            title={countLabel(entry.count)}
            onClick={() => jump(entry.months[0]?.period ?? entry.year)}
          >
            {entry.year}
          </button>
          {activeYear === entry.year && (
            <ol>
              {entry.months.map((month) => (
                <li key={month.period}>
                  <button
                    type="button"
                    aria-current={active === month.period ? 'true' : undefined}
                    title={countLabel(month.count)}
                    onClick={() => jump(month.period)}
                  >
                    {monthName(month.period).slice(0, 3)}
                    <small>{month.count}</small>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </li>
      ))}
      {periods.undated > 0 && (
        <li>
          <button
            type="button"
            aria-current={active === 'none' ? 'true' : undefined}
            title={countLabel(periods.undated)}
            onClick={() => jump('none')}
          >
            {undatedLabels[criterion]}
          </button>
        </li>
      )}
    </ol>
  );
}

/**
 * Sticky year and month rail on wide screens; a compact date picker dialog on
 * phones and tablets, so old periods open directly without paging.
 */
export function TimelineRail({
  periods,
  criterion,
  active,
  jump,
}: {
  periods: DocumentPeriods | undefined;
  criterion: DocumentDateCriterion;
  active: string | undefined;
  jump: (period: string) => void;
}) {
  const [picker, setPicker] = useState(false);
  if (!periods || (!periods.months.length && !periods.undated)) return null;
  return (
    <>
      <nav className="documents-rail" aria-label="Ir a un periodo">
        <p>Ir a</p>
        <PeriodList
          periods={periods}
          criterion={criterion}
          active={active}
          jump={jump}
        />
      </nav>
      <div className="documents-rail-button">
        <Button variant="secondary" onClick={() => setPicker(true)}>
          <Icon name="calendar" /> Ir a fecha
        </Button>
      </div>
      {picker && (
        <Dialog title="Ir a un periodo" sheet onClose={() => setPicker(false)}>
          <div className="documents-rail-sheet">
            <PeriodList
              periods={periods}
              criterion={criterion}
              active={active}
              jump={(period) => {
                setPicker(false);
                jump(period);
              }}
            />
          </div>
        </Dialog>
      )}
    </>
  );
}
