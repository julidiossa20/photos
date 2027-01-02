import { Button } from '@photos/ui/Button';
import { ContextMenu } from '@photos/ui/ContextMenu';
import { Icon } from '@photos/ui/Icon';
import { IconButton } from '@photos/ui/IconButton';
import type { CSSProperties } from 'react';
import { useSearchParams } from 'react-router-dom';
import './meals.css';
import { type Item, today } from '../../../client';
import { type Group, mealSlots } from '../../../RecordForm';
import {
  mealName,
  offset,
  slot,
  slotRank,
  smallDate,
} from '../../../utils/homePresentation';
import {
  type MealView,
  mealViews,
  periodDays,
  periodRange,
  periodTitle,
  shiftPeriod,
} from '../../../utils/periods';
import { RecipeImage } from '../../views/RecipePhoto';
import { saveMealView } from './mealView';

type SlotKey = keyof typeof mealSlots;
const slotOrder = Object.keys(mealSlots) as SlotKey[];
const mainSlots: SlotKey[] = ['breakfast', 'lunch', 'dinner'];
const weekday = new Intl.DateTimeFormat('es', {
  weekday: 'short',
  timeZone: 'UTC',
});
const longDay = new Intl.DateTimeFormat('es', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
const weekdayNames = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
const units: Record<MealView, string> = {
  day: 'Día',
  week: 'Semana',
  fortnight: 'Quincena',
  month: 'Mes',
};
const at = (date: string) => new Date(`${date}T12:00:00Z`);
const plural = (count: number) =>
  count === 1 ? '1 comida' : `${count} comidas`;

/** Meal planner with day, week, fortnight and month views over one navigation bar. */
export function MealPlanner({
  anchor,
  view,
  identity,
  meals,
  recipes,
  edit,
  remove,
}: {
  anchor: string;
  view: MealView;
  identity?: string;
  meals: Item[];
  recipes: Item[];
  edit(group: Group, item?: Partial<Item>): void;
  remove(item: Item): void;
}) {
  const [params, setParams] = useSearchParams();
  const current = today();
  const days = periodDays(periodRange(view, anchor));

  function show(date: string, nextView: MealView = view) {
    if (nextView !== view) saveMealView(identity, nextView);
    setParams({
      ...Object.fromEntries(params),
      date,
      month: date.slice(0, 7),
      range: nextView,
    });
  }
  const byDay = (date: string) =>
    meals
      .filter((meal) => smallDate(meal.day) === date)
      .sort((left, right) => slotRank(left.slot) - slotRank(right.slot));
  const name = (meal: Item) => mealName(meal, recipes);

  function mealCard(meal: Item, date: string) {
    const recipe = recipes.find(({ id }) => id === meal.recipe_id);
    return (
      <li key={meal.id} className="home-meal">
        <button
          type="button"
          className="home-meal-open"
          onClick={() => edit('meals', meal)}
        >
          {recipe && (
            <RecipeImage recipe={recipe} className="home-meal-thumb" />
          )}
          <span>
            <small>
              {slot(meal.slot, meal.slot_label)}
              {meal.favorite ? ' · Favorita' : ''}
            </small>
            <strong>{name(meal)}</strong>
            {meal.servings ? (
              <small>{String(meal.servings)} raciones</small>
            ) : null}
          </span>
        </button>
        <ContextMenu
          label={`Acciones de ${name(meal)}`}
          actions={[
            {
              label: 'Editar',
              icon: 'edit',
              onSelect: () => edit('meals', meal),
            },
            {
              label: 'Repetir otro día',
              icon: 'copy',
              onSelect: () =>
                edit('meals', { ...meal, id: undefined, day: offset(date, 7) }),
            },
            {
              label: 'Retirar',
              icon: 'trash',
              danger: true,
              onSelect: () => remove(meal),
            },
          ]}
        />
      </li>
    );
  }
  function chip(meal: Item) {
    return (
      <li key={meal.id}>
        <button
          type="button"
          className="home-meal-chip"
          onClick={() => edit('meals', meal)}
        >
          <small>{slot(meal.slot, meal.slot_label)}</small> {name(meal)}
        </button>
      </li>
    );
  }
  /** One day grouped by moment; the main moments stay visible to plan them quickly. */
  function agenda(date: string) {
    const planned = byDay(date);
    const shown = slotOrder.filter(
      (key) =>
        mainSlots.includes(key) || planned.some((meal) => meal.slot === key),
    );
    const unknown = planned.filter(
      (meal) => !slotOrder.includes(meal.slot as SlotKey),
    );
    return (
      <>
        {shown.map((key) => {
          const inSlot = planned.filter((meal) => meal.slot === key);
          return (
            <section key={key} className="home-planner-slot">
              <h3>{mealSlots[key]}</h3>
              {inSlot.length > 0 ? (
                <ul>{inSlot.map((meal) => mealCard(meal, date))}</ul>
              ) : (
                <Button
                  variant="subtle"
                  onClick={() => edit('meals', { day: date, slot: key })}
                >
                  <Icon name="plus" />
                  Añadir {mealSlots[key].toLowerCase()}
                </Button>
              )}
            </section>
          );
        })}
        {unknown.length > 0 && (
          <ul>{unknown.map((meal) => mealCard(meal, date))}</ul>
        )}
        <Button variant="subtle" onClick={() => edit('meals', { day: date })}>
          <Icon name="plus" />
          Planificar otra comida
        </Button>
      </>
    );
  }
  function dayHeader(date: string) {
    return (
      <header>
        <span>
          <small>{weekday.format(at(date))}</small>
          <strong>{Number(date.slice(8))}</strong>
        </span>
        {date === current && <em>Hoy</em>}
      </header>
    );
  }

  return (
    <section className="home-planner" aria-label="Planificador de menús">
      <header className="home-planner-bar">
        <div className="home-planner-nav">
          <IconButton
            icon="previous"
            label={`${units[view]} anterior`}
            onClick={() => show(shiftPeriod(view, anchor, -1))}
          />
          <Button variant="secondary" onClick={() => show(current)}>
            Hoy
          </Button>
          <IconButton
            icon="next"
            label={`${units[view]} siguiente`}
            onClick={() => show(shiftPeriod(view, anchor, 1))}
          />
          <h2 aria-live="polite">{periodTitle(view, anchor)}</h2>
        </div>
        <div className="home-planner-tools">
          <fieldset className="home-segmented">
            <legend className="sr-only">Vista</legend>
            {mealViews.map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={view === key}
                onClick={() => show(anchor, key)}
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
      </header>

      {view === 'day' && (
        <div className="home-calendar home-planner-grid home-planner-grid-day">
          <article
            className="home-planner-day"
            data-today={anchor === current || undefined}
            aria-label={longDay.format(at(anchor))}
          >
            {dayHeader(anchor)}
            {agenda(anchor)}
          </article>
        </div>
      )}

      {view === 'week' && (
        <>
          <nav className="home-day-strip" aria-label="Días de la semana">
            {days.map((date) => (
              <button
                type="button"
                key={date}
                aria-pressed={date === anchor}
                data-today={date === current || undefined}
                onClick={() => show(date)}
              >
                <small>{weekday.format(at(date))}</small>
                <strong>{Number(date.slice(8))}</strong>
                {byDay(date).length > 0 && <span aria-hidden="true">•</span>}
              </button>
            ))}
          </nav>
          <div className="home-calendar home-planner-grid home-planner-grid-week">
            {days.map((date) => {
              const planned = byDay(date);
              return (
                <article
                  key={date}
                  className="home-planner-day"
                  data-today={date === current || undefined}
                  data-selected={date === anchor || undefined}
                  aria-label={longDay.format(at(date))}
                >
                  {dayHeader(date)}
                  {planned.length ? (
                    <ul>{planned.map((meal) => mealCard(meal, date))}</ul>
                  ) : (
                    <p className="home-muted">Sin comidas</p>
                  )}
                  <Button
                    variant="subtle"
                    onClick={() => edit('meals', { day: date })}
                  >
                    <Icon name="plus" />
                    Planificar
                  </Button>
                </article>
              );
            })}
          </div>
        </>
      )}

      {view === 'fortnight' && (
        <ol className="home-fortnight">
          {days.map((date) => {
            const planned = byDay(date);
            return (
              <li
                key={date}
                data-today={date === current || undefined}
                data-empty={planned.length === 0 || undefined}
              >
                <button
                  type="button"
                  className="home-fortnight-day"
                  aria-label={`Abrir ${longDay.format(at(date))}`}
                  onClick={() => show(date, 'day')}
                >
                  <small>{weekday.format(at(date))}</small>
                  <strong>{Number(date.slice(8))}</strong>
                </button>
                {planned.length ? (
                  <ul className="home-meal-chips">{planned.map(chip)}</ul>
                ) : (
                  <span className="home-muted">Sin comidas</span>
                )}
                <IconButton
                  icon="plus"
                  label={`Planificar el ${longDay.format(at(date))}`}
                  onClick={() => edit('meals', { day: date })}
                />
              </li>
            );
          })}
        </ol>
      )}

      {view === 'month' && (
        <>
          <div className="home-month">
            {weekdayNames.map((label) => (
              <span key={label} className="home-month-weekday" aria-hidden>
                {label}
              </span>
            ))}
            {days.map((date, index) => {
              const planned = byDay(date);
              return (
                <div
                  key={date}
                  className="home-month-day"
                  data-today={date === current || undefined}
                  data-selected={date === anchor || undefined}
                  data-empty={planned.length === 0 || undefined}
                  style={
                    index === 0
                      ? ({
                          '--home-first-day':
                            ((at(date).getUTCDay() + 6) % 7) + 1,
                        } as CSSProperties)
                      : undefined
                  }
                >
                  <button
                    type="button"
                    className="home-month-open"
                    aria-pressed={date === anchor}
                    aria-label={`${longDay.format(at(date))}: ${planned.length ? plural(planned.length) : 'sin comidas'}`}
                    onClick={() => show(date)}
                  >
                    <strong>{Number(date.slice(8))}</strong>
                    {planned.length > 0 && (
                      <span className="home-month-count" aria-hidden="true">
                        {planned.length}
                      </span>
                    )}
                  </button>
                  {planned.length > 0 && (
                    <ul className="home-meal-chips">
                      {planned.slice(0, 3).map(chip)}
                      {planned.length > 3 && (
                        <li className="home-muted">
                          +{planned.length - 3} más
                        </li>
                      )}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
          <article
            className="home-planner-day home-month-detail"
            data-today={anchor === current || undefined}
            aria-label={longDay.format(at(anchor))}
          >
            <h3>{longDay.format(at(anchor))}</h3>
            {agenda(anchor)}
          </article>
        </>
      )}
    </section>
  );
}
