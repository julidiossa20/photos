import { Button } from '@photos/ui/Button';
import { ContextMenu } from '@photos/ui/ContextMenu';
import { Icon } from '@photos/ui/Icon';
import { useSearchParams } from 'react-router-dom';
import './meals.css';
import { type Item, today } from '../../../client';
import { RecipeImage } from '../../../Dashboard';
import { type Group, mealSlots } from '../../../RecordForm';
import {
  offset,
  smallDate,
  text,
  weekStart,
} from '../../../utils/homePresentation';

const slotOrder = Object.keys(mealSlots) as (keyof typeof mealSlots)[];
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
const dayMonth = new Intl.DateTimeFormat('es', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const at = (date: string) => new Date(`${date}T12:00:00Z`);
const slotRank = (value: unknown) => {
  const rank = slotOrder.indexOf(value as keyof typeof mealSlots);
  return rank < 0 ? slotOrder.length : rank;
};

/** Weekly planner on wide screens and a daily agenda on phones. */
export function MealPlanner({
  anchor,
  meals,
  recipes,
  edit,
  remove,
}: {
  anchor: string;
  meals: Item[];
  recipes: Item[];
  edit(group: Group, item?: Partial<Item>): void;
  remove(item: Item): void;
}) {
  const [params, setParams] = useSearchParams();
  const range = params.get('range') === 'day' ? 'day' : 'week';
  const current = today();

  const start = range === 'week' ? weekStart(anchor) : anchor;
  const days =
    range === 'week'
      ? Array.from({ length: 7 }, (_, index) => offset(start, index))
      : [anchor];
  function show(date: string, nextRange: 'day' | 'week' = range) {
    setParams({
      ...Object.fromEntries(params),
      date,
      month: date.slice(0, 7),
      range: nextRange,
    });
  }
  const title =
    range === 'day'
      ? longDay.format(at(anchor))
      : `Semana del ${dayMonth.format(at(start))} al ${dayMonth.format(at(offset(start, 6)))}`;
  const byDay = (date: string) =>
    meals
      .filter((meal) => smallDate(meal.day) === date)
      .sort((left, right) => slotRank(left.slot) - slotRank(right.slot));
  function mealCard(meal: Item, date: string) {
    const recipe = recipes.find(({ id }) => id === meal.recipe_id);
    return (
      <li key={meal.id} className="home-meal">
        <button
          type="button"
          className="home-meal-open"
          onClick={() => edit('meals', meal)}
        >
          {recipe && range === 'day' && (
            <RecipeImage recipe={recipe} className="home-meal-thumb" />
          )}
          <span>
            <small>
              {mealSlots[meal.slot as keyof typeof mealSlots] ?? 'Comida'}
              {meal.favorite ? ' · Favorita' : ''}
            </small>
            <strong>{text(meal.title)}</strong>
            {meal.servings ? (
              <small>{String(meal.servings)} raciones</small>
            ) : null}
          </span>
        </button>
        <ContextMenu
          label={`Acciones de ${text(meal.title)}`}
          actions={[
            {
              label: 'Editar',
              icon: 'edit',
              onSelect: () => edit('meals', meal),
            },
            {
              label: 'Reutilizar otro día',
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
  return (
    <section className="home-planner" aria-label="Planificador de menús">
      <header className="home-planner-bar">
        <div className="home-planner-nav">
          <Button
            variant="secondary"
            aria-label={range === 'week' ? 'Semana anterior' : 'Día anterior'}
            onClick={() => show(offset(anchor, range === 'week' ? -7 : -1))}
          >
            <Icon name="previous" />
          </Button>
          <Button variant="secondary" onClick={() => show(current)}>
            Hoy
          </Button>
          <Button
            variant="secondary"
            aria-label={range === 'week' ? 'Semana siguiente' : 'Día siguiente'}
            onClick={() => show(offset(anchor, range === 'week' ? 7 : 1))}
          >
            <Icon name="next" />
          </Button>
          <h2>{title}</h2>
        </div>
        <div className="home-planner-tools">
          <fieldset className="home-segmented">
            <legend className="sr-only">Vista</legend>
            <button
              type="button"
              aria-pressed={range === 'week'}
              onClick={() => show(anchor, 'week')}
            >
              Semana
            </button>
            <button
              type="button"
              aria-pressed={range === 'day'}
              onClick={() => show(anchor, 'day')}
            >
              Día
            </button>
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
      {range === 'week' && (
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
      )}
      <div
        className={`home-calendar home-planner-grid home-planner-grid-${range}`}
      >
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
              <header>
                <span>
                  <small>{weekday.format(at(date))}</small>
                  <strong>{Number(date.slice(8))}</strong>
                </span>
                {date === current && <em>Hoy</em>}
              </header>
              {range === 'day' ? (
                slotOrder.map((key) => {
                  const inSlot = planned.filter((meal) => meal.slot === key);
                  return (
                    <section key={key} className="home-planner-slot">
                      <h3>{mealSlots[key]}</h3>
                      {inSlot.length > 0 && (
                        <ul>{inSlot.map((meal) => mealCard(meal, date))}</ul>
                      )}
                      <Button
                        variant="subtle"
                        onClick={() => edit('meals', { day: date, slot: key })}
                      >
                        <Icon name="plus" />
                        Añadir {mealSlots[key].toLowerCase()}
                      </Button>
                    </section>
                  );
                })
              ) : (
                <>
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
                </>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
