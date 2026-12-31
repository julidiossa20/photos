import { Button } from '@photos/ui/Button';
import { Icon } from '@photos/ui/Icon';
import { SelectField } from '@photos/ui/SelectField';
import { Link, useSearchParams } from 'react-router-dom';
import { cents, type Item, type Snapshot, today } from '../../../client';
import { type Group, recordName } from '../../../RecordForm';

import {
  slot,
  smallDate,
  offset,
  weekStart,
  shiftMonth,
  monthLength,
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
  const dateLabel = (date: string) =>
    new Intl.DateTimeFormat('es', {
      weekday: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${date}T12:00:00Z`));
  return (
    <>
      <div className="home-actions">
        <SelectField
          label="Vista"
          value={range}
          onChange={(event) =>
            setParams({
              ...Object.fromEntries(params),
              range: event.currentTarget.value,
            })
          }
        >
          <option value="day">Día</option>
          <option value="week">Semana</option>
          <option value="month">Mes</option>
        </SelectField>
        <Button variant="secondary" onClick={() => move(-1)}>
          <Icon name="previous" /> Anterior
        </Button>
        <Button variant="secondary" onClick={() => move(1)}>
          Siguiente <Icon name="next" />
        </Button>
        <label>
          Fecha{' '}
          <input
            type="date"
            value={anchor}
            onChange={(event) => {
              const value = event.currentTarget.value;
              if (value)
                setParams({
                  ...Object.fromEntries(params),
                  date: value,
                  month: value.slice(0, 7),
                });
            }}
          />
        </label>
      </div>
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
                kind: item.paid
                  ? 'Factura pagada'
                  : item.amount
                    ? 'Factura recibida'
                    : 'Factura programada',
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
            >
              <h3>
                {new Intl.DateTimeFormat('es', {
                  weekday: 'short',
                  day: 'numeric',
                  timeZone: 'UTC',
                }).format(new Date(`${date}T12:00:00Z`))}
              </h3>
              <ShortList
                empty="Sin comidas"
                items={meals.map(
                  (item) => `${slot(item.slot)} · ${item.title}`,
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
                          {kind} · {label}
                        </button>
                      ) : (
                        <Link
                          to={`/?view=${group}&month=${date.slice(0, 7)}${group === 'bills' ? '&bill=all' : ''}`}
                        >
                          {kind} · {label}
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
