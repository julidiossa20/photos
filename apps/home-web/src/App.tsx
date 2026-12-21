import { ApiError } from '@photos/api-client';
import {
  applicationDetails,
  type FamilyStatus,
  homeCountries,
  homeCurrencies,
} from '@photos/shared';
import { AppSwitcher } from '@photos/ui/AppSwitcher';
import { Button } from '@photos/ui/Button';
import { CheckboxField } from '@photos/ui/CheckboxField';
import { ConfirmDialog } from '@photos/ui/ConfirmDialog';
import { Dialog } from '@photos/ui/Dialog';
import { EmptyState } from '@photos/ui/EmptyState';
import { Feedback } from '@photos/ui/Feedback';
import { Icon, type IconName } from '@photos/ui/Icon';
import { InputField } from '@photos/ui/InputField';
import { Panel } from '@photos/ui/Panel';
import { ProgressBar } from '@photos/ui/ProgressBar';
import { RepresentationBanner } from '@photos/ui/RepresentationBanner';
import { SearchField } from '@photos/ui/SearchField';
import { SelectField } from '@photos/ui/SelectField';
import { useAppearance } from '@photos/ui/useAppearance';
import { NavigationGroup, WorkspaceRail } from '@photos/ui/WorkspaceNav';
import { type FormEvent, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  api,
  cents,
  countryNames,
  type Item,
  itemCurrency,
  json,
  message,
  money,
  type Snapshot,
  today,
  withLists,
} from './client';
import { AccountField, DebtPayments, TransferForm } from './Finance';
import {
  type Group,
  labels,
  mealSlots,
  RecordForm,
  recordName,
} from './RecordForm';

const sections = [
  ['start', 'Inicio', 'home'],
  ['meals', 'Menús', 'calendar'],
  ['recipes', 'Recetas', 'archive'],
  ['shopping', 'Compras', 'check'],
  ['money', 'Gastos e ingresos', 'tag'],
  ['accounts', 'Cuentas', 'folder'],
  ['debts', 'Deudas', 'clock'],
  ['bills', 'Facturas', 'clock'],
  ['budgets', 'Presupuestos', 'settings'],
  ['goals', 'Metas', 'favorite'],
  ['calendar', 'Calendario', 'calendar'],
  ['settings', 'Configuración', 'settings'],
] as const satisfies readonly (readonly [string, string, IconName])[];
const navigationGroups: readonly [string, readonly string[]][] = [
  ['Mi hogar', ['start', 'meals', 'recipes', 'shopping']],
  ['Finanzas', ['money', 'accounts', 'bills', 'debts', 'budgets', 'goals']],
  ['Organización', ['calendar', 'settings']],
];
const groups: Record<string, Group[]> = {
  meals: ['meals'],
  recipes: ['recipes'],
  shopping: ['shopping_lists', 'shopping_items'],
  money: ['movements', 'categories'],
  accounts: ['accounts', 'transfers'],
  debts: ['debts'],
  bills: ['bills'],
  budgets: ['budgets'],
  goals: ['goals', 'contributions'],
  calendar: ['events'],
};
const helpTopics: Partial<Record<string, string>> = {
  meals: 'planificar-comidas',
  recipes: 'guardar-una-receta-y-su-foto',
  shopping: 'preparar-la-lista-de-compras',
  money: 'registrar-gastos-e-ingresos',
  accounts: 'gestionar-cuentas-y-transferencias',
  debts: 'registrar-y-corregir-pagos-de-deuda',
  budgets: 'organizar-presupuestos',
  bills: 'pagar-y-dar-seguimiento-a-facturas',
  goals: 'organizar-metas-y-eventos',
  calendar: 'organizar-metas-y-eventos',
};
const slot = (value: unknown) =>
  mealSlots[value as keyof typeof mealSlots] ?? 'Comida';
const text = (value: unknown) => (typeof value === 'string' ? value : '');
const smallDate = (value: unknown) => text(value).slice(0, 10);
const contextEvent = 'photos-family-context-change';
const offset = (date: string, days: number) => {
  const axis = new Date(`${date}T12:00:00Z`);
  axis.setUTCDate(axis.getUTCDate() + days);
  return axis.toISOString().slice(0, 10);
};
const weekStart = (date: string) => {
  const axis = new Date(`${date}T12:00:00Z`);
  const weekday = axis.getUTCDay();
  return offset(date, weekday === 0 ? -6 : 1 - weekday);
};
const shiftMonth = (month: string, count: number) => {
  const axis = new Date(`${month}-01T12:00:00Z`);
  axis.setUTCMonth(axis.getUTCMonth() + count);
  return axis.toISOString().slice(0, 7);
};
const monthLength = (month: string) =>
  new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0),
  ).getUTCDate();

type DialogState =
  | { kind: 'edit'; group: Group; item?: Partial<Item> }
  | { kind: 'remove'; group: Group; item: Item }
  | { kind: 'pay'; item: Item }
  | { kind: 'reverse'; item: Item }
  | { kind: 'history'; group: Group; item: Item }
  | { kind: 'copy' }
  | { kind: 'generate'; list: Item };
function Percent({ value, total }: { value: bigint; total: bigint }) {
  const ratio = total > 0n ? Number((value * 10000n) / total) / 100 : 0;
  return (
    <ProgressBar
      label="Progreso"
      value={Math.round(ratio)}
      tone={ratio >= 100 ? 'danger' : ratio >= 80 ? 'warning' : 'default'}
    />
  );
}
function ShortList({ items, empty }: { items: string[]; empty: string }) {
  return items.length ? (
    <ul className="home-list">
      {items.map((entry, index) => (
        <li key={`${entry}-${index}`}>{entry}</li>
      ))}
    </ul>
  ) : (
    <p className="home-muted">{empty}</p>
  );
}
function History({ group, id }: { group: Group; id: string }) {
  const [rows, setRows] =
    useState<
      {
        id: string;
        operation: string;
        createdAt: string;
        actor: string | null;
        effective: string | null;
      }[]
    >();
  const [next, setNext] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    void api
      .home<
        | {
            items: {
              id: string;
              operation: string;
              createdAt: string;
              actor: string | null;
              effective: string | null;
            }[];
            nextOffset: number | null;
          }
        | {
            id: string;
            operation: string;
            createdAt: string;
            actor: string | null;
            effective: string | null;
          }[]
      >(`/history/${group}/${id}?offset=${attempt * 100}`, {}, request.signal)
      .then(
        (result) => {
          if (request.signal.aborted) return;
          const page = Array.isArray(result) ? result : result.items;
          setNext(Array.isArray(result) ? null : result.nextOffset);
          setRows((previous) =>
            attempt ? [...(previous ?? []), ...page] : page,
          );
        },
        (failure) => {
          if (!request.signal.aborted) setError(message(failure));
        },
      );
    return () => request.abort();
  }, [group, id, attempt]);
  const names: Record<string, string> = {
    created: 'Creación',
    updated: 'Edición',
    removed: 'Registro corregido',
    paid: 'Pago registrado',
    paid_reversed: 'Pago revertido',
    payment_corrected: 'Pago corregido',
    payment_reversed: 'Pago revertido',
    recurrence_withdrawn: 'Vencimiento retirado',
    payment_voided: 'Gasto del pago anulado',
  };
  if (error) return <Feedback error>{error}</Feedback>;
  if (!rows) return <Feedback>Cargando historial…</Feedback>;
  return (
    <>
      <ShortList
        empty="Todavía no hay acciones en el historial."
        items={rows.map(
          (row) =>
            `${names[row.operation] ?? 'Actualización'} · ${row.actor ?? 'Cuenta'}${row.effective && row.effective !== row.actor ? ` como ${row.effective}` : ''} · ${new Date(row.createdAt).toLocaleString('es')}`,
        )}
      />
      {next !== null && (
        <Button variant="secondary" onClick={() => retry((value) => value + 1)}>
          Cargar más historial
        </Button>
      )}
    </>
  );
}
function Ingredients({ recipe }: { recipe: Item }) {
  const base = Number(recipe.servings ?? 1);
  const [servings, setServings] = useState(base);
  const parts = Array.isArray(recipe.ingredients)
    ? (recipe.ingredients as {
        name: string;
        quantity: string | null;
        unit: string;
      }[])
    : [];
  function scale(quantity: string | null) {
    if (quantity === null) return '';
    const [whole, fraction = ''] = quantity.split('.');
    const value =
      (BigInt(whole ?? 0) * 1000n + BigInt(fraction.padEnd(3, '0'))) *
      BigInt(servings);
    const rounded = (value + BigInt(Math.floor(base / 2))) / BigInt(base);
    const decimal = (rounded % 1000n)
      .toString()
      .padStart(3, '0')
      .replace(/0+$/, '');
    return `${rounded / 1000n}${decimal ? `,${decimal}` : ''}`;
  }
  return (
    <details>
      <summary>Ingredientes y preparación</summary>
      <label>
        Raciones{' '}
        <input
          type="number"
          min={1}
          max={1000}
          value={servings}
          onChange={(event) =>
            setServings(
              Math.max(
                1,
                Math.min(
                  1000,
                  Math.trunc(event.currentTarget.valueAsNumber) || 1,
                ),
              ),
            )
          }
        />
      </label>
      <ul className="home-list">
        {parts.map((part, index) => (
          <li key={`${part.name}-${index}`}>
            {part.name} {scale(part.quantity)} {part.unit}
          </li>
        ))}
      </ul>
      <p>{text(recipe.steps)}</p>
      <p>{text(recipe.notes)}</p>
    </details>
  );
}
function RecipeImage({ recipe }: { recipe: Item }) {
  const source =
    recipe.has_image === true
      ? api.homeRecipeImageUrl(recipe.id)
      : typeof recipe.picture_id === 'string'
        ? api.mediaUrl(recipe.picture_id, 'thumbnail')
        : undefined;
  return source ? (
    <img className="home-recipe-image" src={source} alt="" loading="lazy" />
  ) : null;
}

function Dashboard({
  snapshot,
  edit,
}: {
  snapshot: Snapshot;
  edit(group: Group, item?: Partial<Item>): void;
}) {
  const { data, goalTotals, attention, balances = [] } = snapshot;
  const month = snapshot.summary.at(-1)?.month;
  const periods = snapshot.summary.filter((period) => period.month === month);
  const currencies = [
    ...new Set([
      ...balances.map(({ currency }) => currency),
      ...periods.map(({ currency }) => currency),
    ]),
  ].sort();
  const pending = data.bills.filter((item) => !item.paid);
  const moment = today();
  const nextMeals = data.meals.filter((item) => smallDate(item.day) >= moment);
  const todaysMeals = nextMeals.filter(
    (item) => smallDate(item.day) === moment,
  );
  return (
    <div className="home-section">
      <section className="home-today">
        <div>
          <h2>Hoy en casa</h2>
          <p>
            {new Intl.DateTimeFormat('es', { dateStyle: 'full' }).format(
              new Date(),
            )}
          </p>
        </div>
        <div className="home-actions">
          <Button onClick={() => edit('movements')}>
            Registrar movimiento
          </Button>
          <Button variant="secondary" onClick={() => edit('meals')}>
            Planificar comida
          </Button>
        </div>
      </section>
      <section aria-label="Saldos por moneda" className="home-balances">
        {currencies.map((currency) => (
          <Panel key={currency} className="home-balance">
            <h2>{currency}</h2>
            <strong className="home-value">
              {money(
                cents(
                  balances.find((row) => row.currency === currency)?.amount,
                ),
                currency,
              )}
            </strong>
            <p>Saldo acumulado</p>
          </Panel>
        ))}
      </section>
      <div className="home-panels">
        <Panel className="home-menu-card">
          <h2>Menú de hoy</h2>
          {todaysMeals.length ? (
            <div className="home-meal-cards">
              {todaysMeals.map((meal) => {
                const recipe = data.recipes.find(
                  ({ id }) => id === meal.recipe_id,
                );
                return (
                  <article key={meal.id} className="home-meal-card">
                    {recipe && <RecipeImage recipe={recipe} />}
                    <div>
                      <p>{slot(meal.slot)}</p>
                      <strong>{text(meal.title)}</strong>
                      {meal.servings ? (
                        <p>{String(meal.servings)} raciones</p>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <p>Todavía no hay comidas para hoy.</p>
          )}
          <h3>Próximas comidas</h3>
          <ShortList
            items={nextMeals
              .filter((item) => smallDate(item.day) > moment)
              .slice(0, 5)
              .map((item) => `${item.day} · ${item.title}`)}
            empty="No hay próximas comidas en el mes."
          />
          <Link to="/?view=meals">Abrir menús</Link>
        </Panel>
        <Panel>
          <h2>
            Facturas por pagar{attention ? ` · ${attention.pending}` : ''}
          </h2>
          <ShortList
            items={pending
              .slice(0, 6)
              .map(
                (item) =>
                  `${item.due} · ${item.name} · ${money(cents(item.amount), itemCurrency(item, snapshot.currency))}`,
              )}
            empty="No hay vencimientos pendientes."
          />
          <Link to="/?view=bills">Abrir facturas</Link>
        </Panel>
        <Panel>
          <h2>Lista de compras</h2>
          <ShortList
            items={data.shopping_items
              .filter((item) => !item.bought)
              .slice(0, 8)
              .map(recordName)}
            empty="No hay productos pendientes."
          />
          <Link to="/?view=shopping">Abrir compras</Link>
        </Panel>
        <Panel>
          <h2>Metas de ahorro</h2>
          {data.goals.slice(0, 5).map((goal) => (
            <div key={goal.id}>
              <strong>{recordName(goal)}</strong>
              <Percent
                value={cents(
                  goalTotals.find(({ goal_id }) => goal_id === goal.id)?.amount,
                )}
                total={cents(goal.target)}
              />
            </div>
          ))}
          {!data.goals.length && <p>No hay metas configuradas.</p>}
          <Link to="/?view=goals">Abrir metas</Link>
        </Panel>
        <Panel>
          <h2>Próximos eventos</h2>
          <ShortList
            items={data.events
              .filter((item) => smallDate(item.day) >= moment)
              .slice(0, 5)
              .map((item) => `${item.day} · ${recordName(item)}`)}
            empty="No hay eventos próximos en el periodo."
          />
          <Link to="/?view=calendar">Abrir calendario</Link>
        </Panel>
      </div>
      <section className="home-section">
        <h2>Actividad financiera del periodo</h2>
        {currencies.map((currency) => {
          const period = periods.find((row) => row.currency === currency);
          const income = cents(period?.income);
          const expenses = cents(period?.expenses);
          const available = snapshot.available.find(
            (item) => item.currency === currency,
          );
          const metrics = [
            ['Ingresos del mes', money(income, currency)],
            ['Gastos del mes', money(expenses, currency)],
            ['Resultado del mes', money(income - expenses, currency)],
            [
              'Presupuesto disponible',
              available
                ? money(cents(available.amount), currency)
                : 'Sin presupuesto',
            ],
          ];
          return (
            <Panel key={currency}>
              <h3>{currency}</h3>
              <dl className="home-metrics">
                {metrics.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </Panel>
          );
        })}
        <div className="home-attention">
          <Link to="/?view=bills">
            <strong>{attention?.overdue ?? 0}</strong> vencidas
          </Link>
          <Link to="/?view=bills">
            <strong>{attention?.upcoming ?? 0}</strong> por vencer esta semana
          </Link>
          <Link to="/?view=shopping">
            <strong>{attention?.shopping ?? 0}</strong> por comprar
          </Link>
          <Link to="/?view=debts">
            <strong>{attention?.open_debts ?? 0}</strong> deudas abiertas
          </Link>
        </div>
      </section>
      <div className="home-actions">
        <Button variant="secondary" onClick={() => edit('bills')}>
          Añadir factura
        </Button>
      </div>
    </div>
  );
}
function FlowComparison({ snapshot }: { snapshot: Snapshot }) {
  const month = snapshot.summary.at(-1)?.month;
  return snapshot.summary
    .filter((row) => row.month === month)
    .map(({ income, expenses, currency }) => {
      const received = cents(income);
      const spent = cents(expenses);
      let max = received;
      if (spent > max) max = spent;
      return (
        <Panel className="home-comparison" key={currency}>
          <h2>Ingresos y gastos del mes · {currency}</h2>
          <label>
            Ingresos · {money(received, currency)}
            <progress
              max={100}
              value={max ? Number((received * 100n) / max) : 0}
            />
          </label>
          <label>
            Gastos · {money(spent, currency)}
            <progress
              max={100}
              value={max ? Number((spent * 100n) / max) : 0}
            />
          </label>
          <strong>Saldo {money(received - spent, currency)}</strong>
        </Panel>
      );
    });
}
function Calendar({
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
                kind: 'Factura',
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

function Details({
  group,
  item,
  snapshot,
}: {
  group: Group;
  item: Item;
  snapshot: Snapshot;
}) {
  const value = cents(item.amount);
  const { data, byCategory, goalTotals } = snapshot;
  const currency = itemCurrency(
    group === 'contributions'
      ? data.goals.find((goal) => goal.id === item.goal_id)
      : item,
    snapshot.currency,
  );
  const recipe = data.recipes.find((row) => row.id === item.recipe_id);
  const category = data.categories.find((row) => row.id === item.category_id);
  const total = cents(item.target);
  const saved = cents(
    goalTotals.find(({ goal_id }) => goal_id === item.id)?.amount,
  );
  const used = cents(
    byCategory.find(
      (row) =>
        row.category_id === item.category_id &&
        row.currency === currency &&
        row.country === item.country,
    )?.amount,
  );
  if (group === 'recipes')
    return (
      <>
        <RecipeImage recipe={item} />
        <p>{item.description as string}</p>
        <p>
          {String(item.servings)} raciones
          {item.minutes ? ` · ${item.minutes} minutos` : ''}
        </p>
        <Ingredients recipe={item} />
      </>
    );
  if (group === 'accounts')
    return (
      <>
        <p>
          {
            (
              { bank: 'Banco', cash: 'Efectivo', card: 'Tarjeta' } as Record<
                string,
                string
              >
            )[text(item.account_kind)]
          }
        </p>
        <p>
          Saldo <strong>{money(cents(item.balance), currency)}</strong>
        </p>
        <p>Saldo inicial {money(cents(item.opening_balance), currency)}</p>
      </>
    );
  if (group === 'transfers') {
    const source = item.source as { name: string; currency: string };
    const destination = item.destination as { name: string; currency: string };
    return (
      <>
        <p>
          {source.name} → {destination.name}
        </p>
        <p>
          {money(cents(item.source_amount), source.currency)} →{' '}
          {money(cents(item.destination_amount), destination.currency)}
        </p>
        <p>
          {smallDate(item.day)} · {item.reversed ? 'Revertida' : 'Registrada'}
          {source.currency !== destination.currency
            ? ` · Tasa ${item.rate} (${item.rate_day})`
            : ''}
          {cents(item.fee) > 0n
            ? ` · Comisión ${money(cents(item.fee), source.currency)}`
            : ''}
        </p>
        {item.notes ? <p>{text(item.notes)}</p> : null}
      </>
    );
  }
  if (group === 'debts')
    return (
      <>
        <p>
          {text(item.creditor)} ·{' '}
          {item.status === 'paid'
            ? 'Pagada'
            : item.status === 'overdue'
              ? 'Vencida'
              : 'Pendiente'}
        </p>
        <p>
          Capital pendiente{' '}
          <strong>{money(cents(item.remaining), currency)}</strong> de{' '}
          {money(cents(item.principal), currency)}
        </p>
        {item.due ? <p>Próximo vencimiento {smallDate(item.due)}</p> : null}
        {item.installment ? (
          <p>Cuota prevista {money(cents(item.installment), currency)}</p>
        ) : null}
        {item.notes ? <p>{text(item.notes)}</p> : null}
      </>
    );
  if (group === 'meals')
    return (
      <p>
        {smallDate(item.day)} · {slot(item.slot)} · {String(item.servings)}{' '}
        raciones{recipe ? ` · ${recordName(recipe)}` : ''}
      </p>
    );
  if (group === 'movements')
    return (
      <>
        <p>
          {smallDate(item.day)} ·{' '}
          {item.kind === 'income'
            ? 'Ingreso'
            : item.debt_payment_id
              ? 'Pago de deuda'
              : 'Gasto'}{' '}
          · <strong>{money(value, currency)}</strong>
          {category ? ` · ${recordName(category)}` : ''}
        </p>
        {item.debt_payment_id != null && (
          <p>
            Capital {money(cents(item.debt_principal), currency)} · Coste{' '}
            {money(value - cents(item.debt_principal), currency)}
          </p>
        )}
        {item.actor_name != null && (
          <p className="home-muted">
            {text(item.actor_name)}
            {item.effective_name !== item.actor_name
              ? ` como ${text(item.effective_name)}`
              : ''}
          </p>
        )}
      </>
    );
  if (group === 'bills')
    return (
      <p>
        <strong>{money(value, currency)}</strong> ·{' '}
        {item.paid
          ? `Pagada el ${item.paid}`
          : `${smallDate(item.due) < today() ? 'Vencida' : 'Pendiente'} · ${item.due}`}
        {item.provider ? ` · ${item.provider}` : ''}
      </p>
    );
  if (group === 'budgets')
    return (
      <>
        <p>
          Asignado {money(value, currency)} · Usado {money(used, currency)}
        </p>
        <p
          className={
            used >= value
              ? 'home-money-warning'
              : used * 100n >= value * 80n
                ? 'home-money-near'
                : undefined
          }
        >
          Disponible {money(value - used, currency)}
        </p>
        <strong>
          {used > value
            ? 'Presupuesto superado'
            : used === value
              ? 'Presupuesto agotado'
              : used * 100n >= value * 80n
                ? 'Cerca del límite'
                : 'Dentro del presupuesto'}
        </strong>
        <Percent value={used} total={value} />
      </>
    );
  if (group === 'goals')
    return (
      <>
        <p>
          {money(saved, currency)} de {money(total, currency)}
          {item.due ? ` · ${item.due}` : ''}
        </p>
        <Percent value={saved} total={total} />
        <p>Faltan {money(saved >= total ? 0n : total - saved, currency)}</p>
        <p>{text(item.description)}</p>
      </>
    );
  if (group === 'contributions')
    return (
      <p>
        {item.kind === 'withdrawal' ? 'Retiro' : 'Aportación'} ·{' '}
        {money(value, currency)} · {item.day as string}
        {item.notes ? ` · ${item.notes}` : ''}
      </p>
    );
  if (group === 'events')
    return (
      <p>
        {smallDate(item.day)} {text(item.notes)}
      </p>
    );
  return null;
}

function ActionForm({
  state,
  submit,
}: {
  state: Exclude<
    DialogState,
    | { kind: 'edit' }
    | { kind: 'remove' }
    | { kind: 'reverse' }
    | { kind: 'history' }
  >;
  submit(value: Record<string, string>): Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(
      new FormData(event.currentTarget),
    ) as Record<string, string>;
    setBusy(true);
    setError('');
    try {
      await submit(values);
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="home-fields" onSubmit={(event) => void send(event)}>
      {state.kind === 'pay' ? (
        <>
          <InputField
            name="day"
            label="Fecha de pago"
            type="date"
            defaultValue={today()}
            required
          />
          <InputField name="method" label="Método de pago" />
          <AccountField
            name="account_id"
            label="Cuenta de pago"
            currency={itemCurrency(state.item, 'COP')}
            optional
          />
        </>
      ) : (
        <>
          <InputField
            name="start"
            label="Desde"
            type="date"
            defaultValue={today()}
            required
          />
          <InputField
            name="end"
            label="Hasta"
            type="date"
            defaultValue={offset(today(), 6)}
            required
          />
          {state.kind === 'copy' && (
            <InputField
              name="destination"
              label="Copiar desde esta fecha"
              type="date"
              defaultValue={offset(today(), 7)}
              required
            />
          )}
        </>
      )}
      {error && <Feedback error>{error}</Feedback>}
      <Button disabled={busy}>Confirmar</Button>
    </form>
  );
}

export function App() {
  const [theme, setTheme] = useAppearance();
  const [params, setParams] = useSearchParams();
  const requested = params.get('view');
  const current = sections.some(([key]) => key === requested)
    ? (requested ?? 'start')
    : 'start';
  const requestedMonth = params.get('month') ?? '';
  const period = `${/^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonth) ? requestedMonth : today().slice(0, 7)}-01`;
  const query = (params.get('q') ?? '').slice(0, 120);
  const rawCountry = params.get('country');
  const country = homeCountries.find((value) => value === rawCountry);
  const rawCurrency = params.get('currency');
  const selectedCurrency = homeCurrencies.find(
    (value) => value === rawCurrency,
  );
  const [family, setFamily] = useState<FamilyStatus>();
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dialog, setDialog] = useState<DialogState>();
  const [list, setList] = useState('');
  const [revision, reload] = useState(0);
  const [locked, setLocked] = useState(false);
  const [recipeQuery, setRecipeQuery] = useState('');
  const [mealFavorites, setMealFavorites] = useState(false);
  const [moneyType, setMoneyType] = useState('');
  const [category, setCategory] = useState('');
  const billState =
    params.get('bill') &&
    ['pending', 'overdue', 'paid', 'all'].includes(params.get('bill') ?? '')
      ? String(params.get('bill'))
      : 'pending';
  const [sessionReady, setSessionReady] = useState(false);
  const [sessionAttempt, retrySession] = useState(0);
  const rangeParam = params.get('range');
  const anchorDate = /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') ?? '')
    ? String(params.get('date'))
    : today();
  const mealWindow =
    ['meals', 'calendar'].includes(current) &&
    ['day', 'week', 'month'].includes(rangeParam ?? '')
      ? rangeParam === 'day'
        ? { from: anchorDate, to: anchorDate }
        : rangeParam === 'week'
          ? {
              from: weekStart(anchorDate),
              to: offset(weekStart(anchorDate), 6),
            }
          : {
              from: `${period.slice(0, 7)}-01`,
              to: offset(
                `${period.slice(0, 7)}-01`,
                monthLength(period.slice(0, 7)) - 1,
              ),
            }
      : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: Retrying the session reloads the family context.
  useEffect(() => {
    const request = new AbortController();
    function reloadContext() {
      api.suspendFamilyRequests();
      setFamily(undefined);
      setSnapshot(undefined);
      window.location.reload();
    }
    function storage(event: StorageEvent) {
      if (event.key === contextEvent) reloadContext();
    }
    function cached(event: PageTransitionEvent) {
      if (event.persisted) reloadContext();
    }
    function hidden(event: PageTransitionEvent) {
      if (event.persisted) document.body.hidden = true;
    }
    void api.familyStatus(request.signal).then(
      (value) => {
        if (request.signal.aborted) return;
        api.setFamilyContext(value.contextId);
        setFamily(value);
        setSessionReady(true);
      },
      (failure) => {
        if (request.signal.aborted) return;
        if (failure instanceof ApiError && failure.status === 401)
          window.location.replace('/auth/');
        else {
          setError(message(failure));
          setSessionReady(true);
        }
      },
    );
    window.addEventListener('storage', storage);
    window.addEventListener('pageshow', cached);
    window.addEventListener('pagehide', hidden);
    return () => {
      request.abort();
      window.removeEventListener('storage', storage);
      window.removeEventListener('pageshow', cached);
      window.removeEventListener('pagehide', hidden);
    };
  }, [sessionAttempt]);
  const allowed = family?.applications?.includes('home');
  // biome-ignore lint/correctness/useExhaustiveDependencies: Mutations reload the current period.
  useEffect(() => {
    if (!allowed) return;
    const request = new AbortController();
    const values = new URLSearchParams({
      month: period,
      view: current,
      ...(country ? { country } : {}),
      ...(selectedCurrency ? { currency: selectedCurrency } : {}),
      ...(current === 'recipes' && recipeQuery
        ? { q: recipeQuery.slice(0, 120) }
        : (current === 'money' || current === 'debts') && query
          ? { q: query }
          : {}),
      ...(current === 'shopping' && list ? { list } : {}),
      ...(current === 'money' && moneyType ? { kind: moneyType } : {}),
      ...(current === 'money' && category ? { category } : {}),
      ...(current === 'bills' ? { billState } : {}),
      ...(['bills', 'start', 'meals', 'calendar'].includes(current)
        ? { today: today() }
        : {}),
      ...(mealWindow ? { from: mealWindow.from, to: mealWindow.to } : {}),
    });
    void api.home<Snapshot>(`?${values}`, {}, request.signal).then(
      (value) => {
        if (!request.signal.aborted) {
          setSnapshot(withLists(value));
          setError('');
        }
      },
      (failure) => {
        if (request.signal.aborted) return;
        if (
          failure instanceof ApiError &&
          [401, 403, 409].includes(failure.status)
        ) {
          setSnapshot(undefined);
          if (failure.code === 'APPLICATION_ACCESS_DENIED')
            setFamily(undefined);
        }
        setError(message(failure));
      },
    );
    return () => request.abort();
  }, [
    allowed,
    period,
    query,
    revision,
    current,
    country,
    selectedCurrency,
    recipeQuery,
    list,
    moneyType,
    category,
    billState,
    rangeParam,
    anchorDate,
  ]);
  async function more(group: Group) {
    const position = snapshot?.nextOffsets[group];
    if (position === undefined || locked) return;
    setLocked(true);
    try {
      const filter = new URLSearchParams({
        month: period,
        view: current,
        group,
        offset: String(position),
        ...(country ? { country } : {}),
        ...(selectedCurrency ? { currency: selectedCurrency } : {}),
        today: today(),
        ...(mealWindow ? { from: mealWindow.from, to: mealWindow.to } : {}),
        ...(current === 'recipes' && recipeQuery
          ? { q: recipeQuery.slice(0, 120) }
          : (current === 'money' || current === 'debts') && query
            ? { q: query }
            : {}),
        ...(current === 'shopping' && list ? { list } : {}),
        ...(current === 'money' && moneyType ? { kind: moneyType } : {}),
        ...(current === 'money' && category ? { category } : {}),
        ...(current === 'bills' ? { billState, today: today() } : {}),
      });
      const page = withLists(await api.home<Snapshot>(`?${filter}`));
      setSnapshot((previous) =>
        previous && previous === snapshot
          ? {
              ...previous,
              data: {
                ...previous.data,
                [group]: [...previous.data[group], ...page.data[group]],
              },
              nextOffsets: {
                ...previous.nextOffsets,
                [group]: page.nextOffsets[group],
              },
            }
          : previous,
      );
    } catch (failure) {
      setError(message(failure));
    } finally {
      setLocked(false);
    }
  }
  useEffect(() => {
    if (!family) return;
    const ping = () => {
      void api
        .familyStatus()
        .then((value) => {
          if (
            value.contextId !== family.contextId ||
            value.epoch !== family.epoch
          ) {
            setSnapshot(undefined);
            window.location.reload();
          }
        })
        .catch((failure) => {
          if (
            failure instanceof ApiError &&
            [401, 403, 409].includes(failure.status)
          ) {
            setSnapshot(undefined);
            window.location.replace('/auth/');
          }
        });
    };
    const timer = setInterval(ping, 15000);
    window.addEventListener('focus', ping);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', ping);
    };
  }, [family]);
  function edit(group: Group, item?: Partial<Item>) {
    setDialog({ kind: 'edit', group, item });
  }
  function changed() {
    setDialog(undefined);
    reload((value) => value + 1);
  }
  async function action(path: `/${string}`, options: RequestInit) {
    await api.home(path, options);
    changed();
  }
  async function quick(path: `/${string}`, options: RequestInit) {
    if (locked) return;
    setLocked(true);
    setError('');
    try {
      await action(path, options);
    } catch (failure) {
      setError(message(failure));
    } finally {
      setLocked(false);
    }
  }
  const applications = family?.applications ?? [];
  const data = snapshot?.data;
  const selectedList =
    data?.shopping_lists.find((row) => row.id === list) ??
    data?.shopping_lists[0];
  function display(group: Group) {
    const rows = data?.[group] ?? [];
    if (group === 'shopping_items')
      return rows
        .filter((item) => item.list_id === selectedList?.id)
        .sort(
          (a, b) =>
            Number(Boolean(a.bought)) - Number(Boolean(b.bought)) ||
            text(a.category).localeCompare(text(b.category), 'es') ||
            recordName(a).localeCompare(recordName(b), 'es'),
        );
    if (group === 'recipes')
      return rows.filter((item) =>
        [
          item.name,
          item.category,
          ...(Array.isArray(item.tags) ? item.tags : []),
        ].some((value) =>
          text(value)
            .toLocaleLowerCase()
            .includes(recipeQuery.toLocaleLowerCase()),
        ),
      );
    if (group === 'meals' && mealFavorites)
      return rows.filter((item) => item.favorite);
    if (group === 'movements')
      return rows.filter(
        (item) =>
          (!moneyType || item.kind === moneyType) &&
          (!category || item.category_id === category),
      );
    if (group === 'bills')
      return rows.filter(
        (item) =>
          billState === 'all' ||
          (billState === 'paid'
            ? item.paid
            : billState === 'overdue'
              ? !item.paid && smallDate(item.due) < today()
              : !item.paid),
      );
    return rows;
  }
  function cardName(group: Group, item: Item) {
    if (group === 'transfers')
      return `Transferencia del ${smallDate(item.day)}`;
    if (group === 'budgets')
      return (
        (data?.categories.find((row) => row.id === item.category_id)
          ?.name as string) ?? 'Categoría'
      );
    if (group === 'contributions')
      return (
        (data?.goals.find((row) => row.id === item.goal_id)?.name as string) ??
        'Aportación'
      );
    return recordName(item);
  }
  const title = sections.find(([key]) => key === current)?.[1] ?? 'Inicio';
  const navSections = sections.filter(
    ([key]) => key !== 'settings' || family?.admin,
  );
  const mobilePrimary = ['start', 'meals', 'shopping', 'money'];
  const sectionUrl = (view: string) =>
    `/?${new URLSearchParams({
      view,
      month: period.slice(0, 7),
      ...(country ? { country } : {}),
      ...(selectedCurrency ? { currency: selectedCurrency } : {}),
    })}`;
  return (
    <div className="home-workspace">
      <header className="home-header">
        <Link className="home-brand" to="/">
          <Icon name="home" /> <strong>Home</strong>
        </Link>
        <div className="home-actions">
          <AppSwitcher
            current="home"
            destinations={applications.map((id) => ({
              id,
              ...applicationDetails[id],
            }))}
          />
          <a href="/auth/?view=profile&return=home">Mi cuenta</a>
          <a
            href={
              helpTopics[current]
                ? `/auth/help/home#${helpTopics[current]}`
                : '/auth/help?section=home'
            }
          >
            Ayuda
          </a>
          <label>
            Apariencia{' '}
            <select
              value={theme}
              onChange={(event) => setTheme(event.currentTarget.value)}
            >
              <option value="system">Sistema</option>
              <option value="light">Claro</option>
              <option value="dark">Oscuro</option>
            </select>
          </label>
        </div>
      </header>
      {allowed && (
        <>
          <div className="home-rail">
            <WorkspaceRail label="Home">
              {navigationGroups.map(([title, keys]) => (
                <NavigationGroup label={title} key={title}>
                  {navSections
                    .filter(([key]) => keys.includes(key))
                    .map(([key, label, icon]) => (
                      <Link
                        aria-current={key === current ? 'page' : undefined}
                        key={key}
                        to={sectionUrl(key)}
                      >
                        <Icon name={icon} />
                        {label}
                      </Link>
                    ))}
                </NavigationGroup>
              ))}
            </WorkspaceRail>
          </div>
          <nav className="home-mobile-nav" aria-label="Home móvil">
            {navSections
              .filter(([key]) => mobilePrimary.includes(key))
              .map(([key, label, icon]) => (
                <Link
                  key={key}
                  to={sectionUrl(key)}
                  aria-current={key === current ? 'page' : undefined}
                >
                  <Icon name={icon} />
                  {key === 'money' ? 'Finanzas' : label}
                </Link>
              ))}
            <details
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.currentTarget.open = false;
                  event.currentTarget.querySelector('summary')?.focus();
                }
              }}
            >
              <summary>
                <Icon name="more" />
                Más
              </summary>
              <div className="home-mobile-options">
                {navSections
                  .filter(([key]) => !mobilePrimary.includes(key))
                  .map(([key, label, icon]) => (
                    <Link
                      key={key}
                      to={sectionUrl(key)}
                      aria-current={key === current ? 'page' : undefined}
                      onClick={(event) => {
                        const menu = event.currentTarget.closest('details');
                        if (menu) menu.open = false;
                      }}
                    >
                      <Icon name={icon} />
                      {label}
                    </Link>
                  ))}
              </div>
            </details>
          </nav>
        </>
      )}
      <main className="home-main">
        {family?.represented && (
          <RepresentationBanner name={family.represented.name} />
        )}
        {error && <Feedback error>{error}</Feedback>}
        {notice && <Feedback>{notice}</Feedback>}
        {!sessionReady ? (
          <Feedback>Comprobando la sesión…</Feedback>
        ) : !allowed ? (
          <Panel>
            <h1>Home</h1>
            <p>
              {family
                ? 'Tu cuenta no tiene acceso a Home.'
                : 'Consulta tu cuenta para abrir Home.'}
            </p>
            <a href="/auth/">Ir a Mi espacio familiar</a>
            {!family && error && (
              <Button
                variant="secondary"
                onClick={() => {
                  setSessionReady(false);
                  setError('');
                  retrySession((value) => value + 1);
                }}
              >
                Reintentar sesión
              </Button>
            )}
          </Panel>
        ) : !snapshot || !data ? (
          error ? (
            <Button
              onClick={() => {
                setError('');
                reload((value) => value + 1);
              }}
            >
              Volver a cargar Home
            </Button>
          ) : (
            <Feedback>Cargando el hogar…</Feedback>
          )
        ) : (
          <>
            <div className="home-toolbar">
              <h1>{title}</h1>
              {[
                'start',
                'accounts',
                'debts',
                'money',
                'bills',
                'budgets',
                'goals',
                'calendar',
              ].includes(current) && (
                <div className="home-actions">
                  <SelectField
                    label="País"
                    value={country ?? ''}
                    onChange={(event) => {
                      const next = new URLSearchParams(params);
                      if (event.currentTarget.value)
                        next.set('country', event.currentTarget.value);
                      else next.delete('country');
                      setParams(next);
                    }}
                  >
                    <option value="">Todas</option>
                    <option value="ES">España</option>
                    <option value="CO">Colombia</option>
                    <option value="OTHER">Otros países</option>
                  </SelectField>
                  <SelectField
                    label="Moneda"
                    value={selectedCurrency ?? ''}
                    onChange={(event) => {
                      const next = new URLSearchParams(params);
                      if (event.currentTarget.value)
                        next.set('currency', event.currentTarget.value);
                      else next.delete('currency');
                      setParams(next);
                    }}
                  >
                    <option value="">Todas</option>
                    {homeCurrencies.map((code) => (
                      <option key={code}>{code}</option>
                    ))}
                  </SelectField>
                </div>
              )}
              <label>
                Periodo{' '}
                <input
                  key={period.slice(0, 7)}
                  type="month"
                  defaultValue={period.slice(0, 7)}
                  onBlur={(event) => {
                    const selectedMonth = event.currentTarget.value;
                    if (!selectedMonth) {
                      event.currentTarget.value = period.slice(0, 7);
                      return;
                    }
                    if (selectedMonth !== period.slice(0, 7))
                      setParams({
                        ...Object.fromEntries(params),
                        month: selectedMonth,
                      });
                  }}
                />
              </label>
            </div>
            {current === 'start' && (
              <Dashboard snapshot={snapshot} edit={edit} />
            )}
            {current === 'debts' && (
              <form
                className="home-actions"
                onSubmit={(event) => {
                  event.preventDefault();
                  const search = String(
                    new FormData(event.currentTarget).get('search') ?? '',
                  ).trim();
                  const next = new URLSearchParams(params);
                  if (search) next.set('q', search);
                  else next.delete('q');
                  setParams(next);
                }}
              >
                <SearchField
                  key={query}
                  name="search"
                  label="Buscar deudas"
                  defaultValue={query}
                  maxLength={120}
                />
                <Button variant="secondary">Buscar</Button>
              </form>
            )}
            {current === 'start' &&
              (
                [
                  'meals',
                  'bills',
                  'shopping_items',
                  'goals',
                  'events',
                ] as Group[]
              ).map(
                (group) =>
                  snapshot.nextOffsets[group] !== undefined && (
                    <Button
                      key={group}
                      variant="secondary"
                      disabled={locked}
                      onClick={() => void more(group)}
                    >
                      Cargar más {labels[group].toLowerCase()}
                    </Button>
                  ),
              )}
            {['calendar', 'meals'].includes(current) && (
              <Calendar
                snapshot={snapshot}
                period={period}
                edit={edit}
                mode={current === 'meals' ? 'meals' : 'calendar'}
              />
            )}
            {current === 'calendar' &&
              (['meals', 'events', 'bills', 'goals'] as Group[]).map(
                (group) =>
                  snapshot.nextOffsets[group] !== undefined && (
                    <Button
                      key={group}
                      variant="secondary"
                      disabled={locked}
                      onClick={() => void more(group)}
                    >
                      Cargar más {labels[group].toLowerCase()}
                    </Button>
                  ),
              )}
            {current === 'meals' && (
              <div className="home-actions">
                <Button
                  variant="secondary"
                  onClick={() => setDialog({ kind: 'copy' })}
                >
                  Copiar menú por fechas
                </Button>
                <CheckboxField
                  label="Solo favoritas"
                  checked={mealFavorites}
                  onChange={(event) =>
                    setMealFavorites(event.currentTarget.checked)
                  }
                />
              </div>
            )}
            {current === 'recipes' && (
              <SearchField
                name="recipe-search"
                label="Buscar recetas"
                value={recipeQuery}
                onChange={(event) => setRecipeQuery(event.currentTarget.value)}
              />
            )}
            {current === 'bills' && (
              <label>
                Estado{' '}
                <select
                  value={billState}
                  onChange={(event) =>
                    setParams({
                      ...Object.fromEntries(params),
                      bill: event.currentTarget.value,
                    })
                  }
                >
                  <option value="pending">Por pagar</option>
                  <option value="overdue">Vencidas</option>
                  <option value="paid">Pagadas</option>
                  <option value="all">Todas</option>
                </select>
              </label>
            )}
            {current === 'money' && (
              <>
                <FlowComparison snapshot={snapshot} />
                <div className="home-actions">
                  <form
                    className="home-actions"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const q = String(
                        new FormData(event.currentTarget).get('q') ?? '',
                      );
                      setParams({ ...Object.fromEntries(params), q });
                    }}
                  >
                    <SearchField
                      label="Buscar movimientos"
                      name="q"
                      defaultValue={query}
                    />
                    <Button variant="secondary">Buscar</Button>
                  </form>
                  <label>
                    Tipo{' '}
                    <select
                      value={moneyType}
                      onChange={(event) =>
                        setMoneyType(event.currentTarget.value)
                      }
                    >
                      <option value="">Todos</option>
                      <option value="expense">Gastos</option>
                      <option value="income">Ingresos</option>
                    </select>
                  </label>
                  <label>
                    Categoría{' '}
                    <select
                      value={category}
                      onChange={(event) =>
                        setCategory(event.currentTarget.value)
                      }
                    >
                      <option value="">Todas</option>
                      {data.categories.map((row) => (
                        <option key={row.id} value={row.id}>
                          {recordName(row)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <a
                    href={api.homeLedgerUrl(period, {
                      country,
                      currency: selectedCurrency,
                    })}
                  >
                    Exportar mes en CSV
                  </a>
                </div>
                <div className="home-panels">
                  <Panel>
                    <h2>Evolución mensual</h2>
                    <table className="home-table">
                      <thead>
                        <tr>
                          <th>Mes</th>
                          <th>Moneda</th>
                          <th>Ingresos</th>
                          <th>Gastos</th>
                        </tr>
                      </thead>
                      <tbody>
                        {snapshot.summary.map((month) => (
                          <tr key={`${month.month}-${month.currency}`}>
                            <th>{month.month}</th>
                            <td>{month.currency}</td>
                            <td>
                              {money(cents(month.income), month.currency)}
                            </td>
                            <td>
                              {money(cents(month.expenses), month.currency)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </Panel>
                  <Panel>
                    <h2>Gastos por categoría</h2>
                    <ShortList
                      items={snapshot.byCategory.map(
                        (row) =>
                          `${row.name} · ${countryNames[row.country as keyof typeof countryNames] ?? row.country} · ${money(cents(row.amount), row.currency)}`,
                      )}
                      empty="No hay gastos para este periodo."
                    />
                  </Panel>
                </div>
              </>
            )}
            {current === 'settings' && family?.admin && (
              <Panel>
                <h2>Moneda predeterminada</h2>
                <p>
                  Se propone al registrar nuevas operaciones. Cada registro
                  conserva su moneda.
                </p>
                <form
                  className="home-actions"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void quick(
                      '/settings',
                      json('PATCH', {
                        currency: new FormData(event.currentTarget).get(
                          'currency',
                        ),
                      }),
                    );
                  }}
                >
                  <label>
                    Moneda{' '}
                    <select name="currency" defaultValue={snapshot.currency}>
                      {homeCurrencies.map((code) => (
                        <option key={code}>{code}</option>
                      ))}
                    </select>
                  </label>
                  <Button disabled={locked}>Guardar</Button>
                </form>
              </Panel>
            )}
            {(groups[current] ?? []).map((group) => {
              const records = display(group);
              return (
                <section className="home-section" key={group}>
                  <div className="home-toolbar">
                    <h2>{labels[group]}</h2>
                    <Button
                      variant="secondary"
                      disabled={group === 'shopping_items' && !selectedList}
                      onClick={() =>
                        edit(
                          group,
                          group === 'shopping_items'
                            ? { list_id: selectedList?.id }
                            : group === 'budgets'
                              ? { month: period }
                              : undefined,
                        )
                      }
                    >
                      <Icon name="plus" />
                      {group === 'transfers'
                        ? 'Transferir entre cuentas'
                        : 'Añadir'}
                    </Button>
                  </div>
                  {group === 'shopping_items' && selectedList && (
                    <div className="home-actions">
                      <strong>{recordName(selectedList)}</strong>
                      <Button
                        variant="secondary"
                        onClick={() =>
                          setDialog({ kind: 'generate', list: selectedList })
                        }
                      >
                        Generar desde menús
                      </Button>
                    </div>
                  )}
                  {records.length === 0 && (
                    <EmptyState
                      title="Todavía no hay registros"
                      description="Los registros que guardes en esta sección aparecerán aquí."
                    />
                  )}
                  <div className="home-cards">
                    {records.map((item) => (
                      <Panel
                        key={item.id}
                        className={`home-card ${group === 'shopping_items' ? 'home-checklist' : ''}`}
                      >
                        {group === 'shopping_items' ? (
                          <label
                            className={`home-check ${item.bought ? 'home-bought' : ''}`}
                          >
                            <input
                              type="checkbox"
                              checked={Boolean(item.bought)}
                              disabled={locked}
                              onChange={(event) =>
                                void quick(
                                  `/${group}/${item.id}`,
                                  json('PATCH', {
                                    list_id: item.list_id,
                                    name: item.name,
                                    quantity:
                                      item.quantity === null
                                        ? null
                                        : String(item.quantity),
                                    unit: item.unit,
                                    category: item.category,
                                    bought: event.currentTarget.checked,
                                  }),
                                )
                              }
                            />{' '}
                            {recordName(item)}{' '}
                            {item.quantity === null
                              ? ''
                              : String(item.quantity ?? '')}{' '}
                            {text(item.unit)}
                          </label>
                        ) : (
                          <h3>
                            {group === 'goals' && (
                              <Icon
                                name={
                                  ([
                                    'favorite',
                                    'calendar',
                                    'folder',
                                    'tag',
                                  ].includes(text(item.icon))
                                    ? item.icon
                                    : 'favorite') as IconName
                                }
                              />
                            )}{' '}
                            {cardName(group, item)}
                          </h3>
                        )}
                        {group === 'shopping_items' &&
                          item.category != null && (
                            <p className="home-muted">{text(item.category)}</p>
                          )}
                        <Details
                          group={group}
                          item={item}
                          snapshot={snapshot}
                        />
                        {typeof item.document_id === 'string' && (
                          <a href={`/documents/view/${item.document_id}`}>
                            Abrir documento
                          </a>
                        )}
                        <div className="home-actions">
                          {group === 'shopping_lists' && (
                            <>
                              <Button
                                variant="secondary"
                                onClick={() => setList(item.id)}
                              >
                                Abrir lista
                              </Button>
                              <Button
                                variant="subtle"
                                disabled={locked}
                                onClick={() =>
                                  void quick(
                                    `/shopping_lists/${item.id}/copy`,
                                    json('POST', {}),
                                  )
                                }
                              >
                                Duplicar
                              </Button>
                            </>
                          )}
                          {group === 'bills' && !item.paid && (
                            <Button
                              onClick={() => setDialog({ kind: 'pay', item })}
                            >
                              Registrar pago
                            </Button>
                          )}
                          {group === 'bills' && !!item.paid && (
                            <Button
                              variant="secondary"
                              onClick={() =>
                                setDialog({ kind: 'reverse', item })
                              }
                            >
                              Corregir pago
                            </Button>
                          )}
                          {group === 'debts' && (
                            <DebtPayments debt={item} changed={changed} />
                          )}
                          {[
                            'bills',
                            'movements',
                            'goals',
                            'contributions',
                            'transfers',
                            'debts',
                          ].includes(group) && (
                            <Button
                              variant="subtle"
                              onClick={() =>
                                setDialog({ kind: 'history', group, item })
                              }
                            >
                              Historial
                            </Button>
                          )}
                          {group === 'meals' && (
                            <Button
                              variant="subtle"
                              onClick={() =>
                                edit('meals', {
                                  ...item,
                                  id: undefined,
                                  day: today(),
                                })
                              }
                            >
                              Reutilizar
                            </Button>
                          )}
                          {group === 'goals' && (
                            <>
                              <Button
                                variant="secondary"
                                onClick={() =>
                                  edit('contributions', { goal_id: item.id })
                                }
                              >
                                Añadir aportación
                              </Button>
                              <Button
                                variant="secondary"
                                onClick={() =>
                                  edit('contributions', {
                                    goal_id: item.id,
                                    kind: 'withdrawal',
                                  })
                                }
                              >
                                Registrar retiro
                              </Button>
                            </>
                          )}
                          {group === 'transfers' && !item.reversed && (
                            <Button
                              variant="subtle"
                              onClick={() =>
                                setDialog({ kind: 'remove', group, item })
                              }
                            >
                              Anular transferencia
                            </Button>
                          )}
                          {!(
                            (group === 'bills' && item.paid) ||
                            group === 'transfers' ||
                            (group === 'movements' &&
                              (item.bill_id || item.debt_payment_id))
                          ) && (
                            <>
                              <Button
                                variant="subtle"
                                onClick={() => edit(group, item)}
                              >
                                Editar
                              </Button>
                              <Button
                                variant="subtle"
                                onClick={() =>
                                  setDialog({ kind: 'remove', group, item })
                                }
                              >
                                {group === 'movements'
                                  ? 'Anular'
                                  : group === 'contributions'
                                    ? 'Corregir registro'
                                    : 'Retirar'}
                              </Button>
                            </>
                          )}
                        </div>
                      </Panel>
                    ))}
                  </div>
                  {snapshot.nextOffsets[group] !== undefined && (
                    <Button
                      variant="secondary"
                      disabled={locked}
                      onClick={() => void more(group)}
                    >
                      Cargar más {labels[group].toLowerCase()}
                    </Button>
                  )}
                </section>
              );
            })}
            {dialog?.kind === 'remove' ? (
              <ConfirmDialog
                title={
                  dialog.group === 'movements'
                    ? 'Anular movimiento'
                    : dialog.group === 'transfers'
                      ? 'Anular transferencia'
                      : 'Confirmar retirada'
                }
                message={`Se retirará «${cardName(dialog.group, dialog.item)}» de esta vista.`}
                confirmLabel={
                  dialog.group === 'movements' || dialog.group === 'transfers'
                    ? 'Confirmar anulación'
                    : 'Retirar registro'
                }
                danger
                onClose={() => setDialog(undefined)}
                onConfirm={() =>
                  action(`/${dialog.group}/${dialog.item.id}`, {
                    method: 'DELETE',
                  })
                }
              />
            ) : (
              dialog && (
                <Dialog
                  title={
                    dialog.kind === 'edit'
                      ? dialog.group === 'transfers'
                        ? 'Transferir entre cuentas'
                        : dialog.item?.id
                          ? 'Editar registro'
                          : dialog.group === 'recipes'
                            ? 'Nueva receta'
                            : 'Nuevo registro'
                      : dialog.kind === 'history'
                        ? 'Historial'
                        : dialog.kind === 'reverse'
                          ? 'Corregir pago'
                          : dialog.kind === 'pay'
                            ? 'Registrar pago'
                            : dialog.kind === 'copy'
                              ? 'Copiar planificación'
                              : 'Generar compras'
                  }
                  onClose={() => setDialog(undefined)}
                  confirmUnsaved={
                    dialog.kind === 'edit' || dialog.kind === 'pay'
                  }
                  wide
                >
                  {dialog.kind === 'edit' && dialog.group === 'transfers' ? (
                    <TransferForm done={changed} />
                  ) : dialog.kind === 'edit' ? (
                    <RecordForm
                      group={dialog.group}
                      item={
                        country && !dialog.item?.id
                          ? { country, ...dialog.item }
                          : dialog.item
                      }
                      currency={selectedCurrency ?? snapshot.currency}
                      data={data}
                      period={period}
                      applications={applications}
                      commit={(change) =>
                        action(
                          dialog.item?.id
                            ? `/${dialog.group}/${dialog.item.id}`
                            : `/${dialog.group}`,
                          json(dialog.item?.id ? 'PATCH' : 'POST', change),
                        )
                      }
                    />
                  ) : dialog.kind === 'history' ? (
                    <History group={dialog.group} id={dialog.item.id} />
                  ) : dialog.kind === 'reverse' ? (
                    <form
                      className="home-fields"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const keepNext = new FormData(event.currentTarget).has(
                          'keepNext',
                        );
                        if (locked) return;
                        setLocked(true);
                        setError('');
                        void api
                          .home<{ next: string }>(
                            `/bills/${dialog.item.id}/reverse`,
                            json('POST', { keepNext }),
                          )
                          .then(
                            (result) => {
                              changed();
                              setNotice(
                                result.next === 'kept'
                                  ? 'Pago corregido y siguiente factura conservada.'
                                  : 'Pago corregido. El gasto se anuló.',
                              );
                            },
                            (failure) => setError(message(failure)),
                          )
                          .finally(() => setLocked(false));
                      }}
                    >
                      <p>
                        La factura volverá a estar pendiente y el gasto asociado
                        se anulará. El historial conservará ambos registros.
                      </p>
                      <CheckboxField
                        label="Conservar la factura recurrente siguiente"
                        name="keepNext"
                      />
                      {error && <Feedback error>{error}</Feedback>}
                      <Button disabled={locked} variant="danger">
                        Confirmar corrección
                      </Button>
                    </form>
                  ) : (
                    <ActionForm
                      state={dialog}
                      submit={(values) =>
                        action(
                          dialog.kind === 'pay'
                            ? `/bills/${dialog.item.id}/pay`
                            : dialog.kind === 'copy'
                              ? '/meals/copy'
                              : `/shopping_lists/${dialog.list.id}/from-meals`,
                          json(
                            'POST',
                            dialog.kind === 'pay'
                              ? {
                                  ...values,
                                  account_id: values.account_id || null,
                                }
                              : values,
                          ),
                        )
                      }
                    />
                  )}
                </Dialog>
              )
            )}
          </>
        )}
      </main>
    </div>
  );
}
