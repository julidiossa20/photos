import { Button } from '@photos/ui/Button';
import { IconButton } from '@photos/ui/IconButton';
import { SelectField } from '@photos/ui/SelectField';
import type { CSSProperties } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { cents, type Item, type Snapshot, today } from '../../../client';
import { type Group, recordName } from '../../../RecordForm';
import { billStatus, billStatusLabels } from '../../../utils/billStatus';

import {
  mealName,
  monthLength,
  offset,
  shiftMonth,
  slot,
  smallDate,
  weekStart,
} from '../../../utils/homePresentation';
import { ShortList } from '../../views/ShortList';
export function Calendar({
  snapshot,
  period,
  edit,
  mode,
}: {
  snapshot: Snapshot;
  period: string;
  edit(group: Group, item?: Partial<Item>): void;
  mode: 'meals' | 'calendar';
}) {
  const [params, setParams] = useSearchParams();
  const requested = params.get('range');
  const range = ['day', 'week', 'month'].includes(requested ?? '')
    ? String(requested)
    : mode === 'meals'
      ? 'week'
      : 'month';
  const moment = /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') ?? '')
    ? String(params.get('date'))
    : today();
  const month = period.slice(0, 7);
  // A week always renders seven complete days, even across two months.
  const anchor = moment.startsWith(month) ? moment : `${month}-01`;
  const days =
    range === 'day'
      ? [anchor]
      : range === 'week'
        ? Array.from({ length: 7 }, (_, index) =>
            offset(weekStart(anchor), index),
          )
        : Array.from({ length: monthLength(month) }, (_, index) =>
            offset(`${month}-01`, index),
          );
  function move(direction: number) {
    const next =
      range === 'month'
        ? `${shiftMonth(month, direction)}-01`
        : offset(
            range === 'week' ? weekStart(anchor) : anchor,
            direction * (range === 'week' ? 7 : 1),
          );
    setParams({
      ...Object.fromEntries(params),
      date: next,
      month: next.slice(0, 7),
    });
  }
  const { data } = snapshot;
  const current = today();
  const at = (date: string) => new Date(`${date}T12:00:00Z`);
  const dateLabel = (date: string) =>
    new Intl.DateTimeFormat('es', {
      weekday: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(at(date));
  const title =
    range === 'month'
      ? new Intl.DateTimeFormat('es', {
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        }).format(at(`${month}-01`))
      : range === 'week'
        ? `${dateLabel(days[0] ?? anchor)} – ${dateLabel(days[6] ?? anchor)}`
        : new Intl.DateTimeFormat('es', {
            dateStyle: 'full',
            timeZone: 'UTC',
          }).format(at(anchor));
  const unit = { day: 'Día', week: 'Semana', month: 'Mes' }[range] ?? 'Mes';
  // Monday-first column of the first day so the month grid lines up with weekdays.
  const firstColumn = ((at(days[0] ?? `${month}-01`).getUTCDay() + 6) % 7) + 1;
  function show(date: string) {
    setParams({
      ...Object.fromEntries(params),
      date,
      month: date.slice(0, 7),
    });
  }
  return (
    <>
      <header className="home-planner-bar">
        <div className="home-planner-nav">
          <IconButton
            icon="previous"
            label={`${unit} anterior`}
            onClick={() => move(-1)}
          />
          <Button variant="secondary" onClick={() => show(current)}>
            Hoy
          </Button>
          <IconButton
            icon="next"
            label={`${unit} siguiente`}
            onClick={() => move(1)}
          />
          <h2>{title}</h2>
        </div>
        <div className="home-planner-tools">
          <fieldset className="home-segmented">
            <legend className="sr-only">Vista</legend>
            {(
              [
                ['day', 'Día'],
                ['week', 'Semana'],
                ['month', 'Mes'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={range === value}
                onClick={() =>
                  setParams({ ...Object.fromEntries(params), range: value })
                }
              >
                {label}
              </button>
            ))}
          </fieldset>
          <label className="home-planner-date">
            <span className="sr-only">Ir a la fecha</span>
            <input
              type="date"
              value={anchor}
              onChange={(event) => {
                if (event.currentTarget.value) show(event.currentTarget.value);
              }}
            />
          </label>
        </div>
      </header>{' '}
      {range === 'week' && (
        <div className="home-week-picker">
          <SelectField
            label="Día de la semana"
            value={anchor}
            onChange={(event) => {
              const date = event.currentTarget.value;
              setParams({
                ...Object.fromEntries(params),
                date,
                month: date.slice(0, 7),
              });
            }}
          >
            {days.map((date) => (
              <option key={date} value={date}>
                {dateLabel(date)}
              </option>
            ))}
          </SelectField>
        </div>
      )}
      <div className={`home-calendar home-calendar-${range}`}>
        {days.map((date) => {
          const meals = data.meals.filter(
            (item) => smallDate(item.day) === date,
          );
          const events = [
            ...data.events
              .filter((item) => smallDate(item.day) === date)
              .map((item) => ({
                label: recordName(item),
                kind: 'Evento',
                item,
                group: 'events' as const,
              })),
            ...data.bills
              .filter((item) => smallDate(item.due) === date)
              .map((item) => ({
                label: recordName(item),
                kind: `Factura · ${billStatusLabels[billStatus(item)].toLowerCase()}`,
                item,
                group: 'bills' as const,
              })),
            ...data.goals
              .filter((item) => smallDate(item.due) === date)
              .map((item) => ({
                label: recordName(item),
                kind: 'Meta',
                item,
                group: 'goals' as const,
              })),
            ...data.debts
              .filter(
                (item) =>
                  smallDate(item.due) === date && cents(item.remaining) > 0n,
              )
              .map((item) => ({
                label: recordName(item),
                kind: 'Deuda',
                item,
                group: 'debts' as const,
              })),
          ];
          return (
            <article
              key={date}
              data-home-selected-day={date === anchor || undefined}
              data-today={date === current || undefined}
              style={
                range === 'month' && date === days[0]
                  ? ({ '--home-first-day': firstColumn } as CSSProperties)
                  : undefined
              }
            >
              <h3>{dateLabel(date)}</h3>
              <ShortList
                empty="Sin comidas"
                items={meals.map(
                  (item) =>
                    `${slot(item.slot, item.slot_label)} · ${mealName(item, data.recipes)}`,
                )}
              />
              {mode === 'calendar' && (
                <ul className="home-calendar-events">
                  {events.map(({ kind, label, item, group }) => (
                    <li key={item.id}>
                      {group === 'events' ? (
                        <button
                          type="button"
                          className="home-text-button"
                          onClick={() => edit(group, item)}
                        >
                          <span className="home-event-kind">{kind}</span>{' '}
                          {label}
                        </button>
                      ) : (
                        <Link
                          to={`/?view=${group}&month=${date.slice(0, 7)}${group === 'bills' ? '&bill=all' : ''}`}
                        >
                          <span className="home-event-kind">{kind}</span>{' '}
                          {label}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <Button
                variant="subtle"
                onClick={() =>
                  edit(mode === 'meals' ? 'meals' : 'events', { day: date })
                }
              >
                {mode === 'meals' ? 'Planificar' : 'Añadir evento'}
              </Button>
            </article>
          );
        })}
      </div>
    </>
  );
}
