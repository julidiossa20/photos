import { ApiError } from '@photos/api-client';
import {
  applicationDetails,
  type FamilyStatus,
  homeCountries,
  homeCurrencies,
  scaleIngredient,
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
import { RepresentationBanner } from '@photos/ui/RepresentationBanner';
import { SearchField } from '@photos/ui/SearchField';
import { SelectField } from '@photos/ui/SelectField';
import { useAppearance } from '@photos/ui/useAppearance';
import { NavigationGroup, WorkspaceRail } from '@photos/ui/WorkspaceNav';
import { type FormEvent, useContext, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  api,
  cents,
  countryNames,
  type Item,
  itemCurrency,
  json,
  message,
  type Snapshot,
  today,
  withLists,
} from './client';
import { Dashboard, RecipeImage } from './Dashboard';
import { AccountField, DebtPayments, TransferForm } from './Finance';
import {
  Amount,
  FinancialPrivacy,
  FinancialProgress,
  FinancialRate,
  PrivacyToggle,
  PrivateComparison,
  usePrivacyPreference,
} from './FinancialPrivacy';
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
    return quantity === null
      ? 'Al gusto'
      : scaleIngredient(quantity, base, servings);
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
function FlowComparison({ snapshot }: { snapshot: Snapshot }) {
  const hidden = useContext(FinancialPrivacy);
  if (hidden)
    return (
      <Panel>
        <h2>Comparación del periodo</h2>
        <PrivateComparison />
      </Panel>
    );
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
            Ingresos · <Amount value={received} currency={currency} />
            <progress
              max={100}
              value={max ? Number((received * 100n) / max) : 0}
            />
          </label>
          <label>
            Gastos · <Amount value={spent} currency={currency} />
            <progress
              max={100}
              value={max ? Number((spent * 100n) / max) : 0}
            />
          </label>
          <strong>
            Saldo <Amount value={received - spent} currency={currency} />
          </strong>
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
  const hidden = useContext(FinancialPrivacy);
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
          Saldo{' '}
          <strong>
            <Amount value={cents(item.balance)} currency={currency} />
          </strong>
        </p>
        <p>
          Saldo inicial{' '}
          <Amount value={cents(item.opening_balance)} currency={currency} />
        </p>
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
          <Amount
            value={cents(item.source_amount)}
            currency={source.currency}
          />{' '}
          →{' '}
          <Amount
            value={cents(item.destination_amount)}
            currency={destination.currency}
          />
        </p>
        <p>
          {smallDate(item.day)} · {item.reversed ? 'Revertida' : 'Registrada'}
          {source.currency !== destination.currency && (
            <>
              {' '}
              · Tasa <FinancialRate value={text(item.rate)} /> (
              {text(item.rate_day)})
            </>
          )}
          {(hidden || cents(item.fee) > 0n) && (
            <>
              {' '}
              · Comisión{' '}
              <Amount value={cents(item.fee)} currency={source.currency} />
            </>
          )}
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
          <strong>
            <Amount value={cents(item.remaining)} currency={currency} />
          </strong>{' '}
          de <Amount value={cents(item.principal)} currency={currency} />
        </p>
        {item.due ? <p>Próximo vencimiento {smallDate(item.due)}</p> : null}
        {item.installment ? (
          <p>
            Cuota prevista{' '}
            <Amount value={cents(item.installment)} currency={currency} />
          </p>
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
          ·{' '}
          <strong>
            <Amount value={value} currency={currency} />
          </strong>
          {category ? ` · ${recordName(category)}` : ''}
        </p>
        {item.debt_payment_id != null && (
          <p>
            Capital{' '}
            <Amount value={cents(item.debt_principal)} currency={currency} /> ·
            Coste{' '}
            <Amount
              value={value - cents(item.debt_principal)}
              currency={currency}
            />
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
        <strong>
          <Amount value={value} currency={currency} />
        </strong>{' '}
        ·{' '}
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
          Asignado <Amount value={value} currency={currency} /> · Usado{' '}
          <Amount value={used} currency={currency} />
        </p>
        <p
          className={
            hidden
              ? undefined
              : used >= value
                ? 'home-money-warning'
                : used * 100n >= value * 80n
                  ? 'home-money-near'
                  : undefined
          }
        >
          Disponible <Amount value={value - used} currency={currency} />
        </p>
        {!hidden && (
          <strong>
            {used > value
              ? 'Presupuesto superado'
              : used === value
                ? 'Presupuesto agotado'
                : used * 100n >= value * 80n
                  ? 'Cerca del límite'
                  : 'Dentro del presupuesto'}
          </strong>
        )}
        <FinancialProgress value={used} total={value} />
      </>
    );
  if (group === 'goals')
    return (
      <>
        <p>
          <Amount value={saved} currency={currency} /> de{' '}
          <Amount value={total} currency={currency} />
          {item.due ? ` · ${item.due}` : ''}
        </p>
        <FinancialProgress value={saved} total={total} />
        <p>
          Faltan{' '}
          <Amount
            value={saved >= total ? 0n : total - saved}
            currency={currency}
          />
        </p>
        <p>{text(item.description)}</p>
      </>
    );
  if (group === 'contributions')
    return (
      <p>
        {item.kind === 'withdrawal' ? 'Retiro' : 'Aportación'} ·{' '}
        <Amount value={value} currency={currency} /> · {item.day as string}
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
  const [account, setAccount] = useState<{ id: string; name: string }>();
  const privacy = usePrivacyPreference(
    account && family
      ? `${account.id}:${family.represented?.id ?? account.id}`
      : undefined,
  );
  const [exportOpen, setExportOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [loadedView, setLoadedView] = useState('');
  const [loadedDashboardFinance, setLoadedDashboardFinance] = useState('');
  const dashboardFinanceKey = JSON.stringify([
    period,
    country,
    selectedCurrency,
  ]);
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
      setAccount(undefined);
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
    void Promise.all([
      api.me(request.signal),
      api.familyStatus(request.signal),
    ]).then(
      ([user, value]) => {
        if (request.signal.aborted) return;
        api.setFamilyContext(value.contextId);
        setAccount(user);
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
  const allowed = !!account && family?.applications?.includes('home');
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
          setLoadedView(current);
          if (current === 'start')
            setLoadedDashboardFinance(dashboardFinanceKey);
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
  const filterControls = (
    <div className="home-actions home-context-filters">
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
      {!['accounts', 'debts', 'goals'].includes(current) && (
        <label>
          Periodo
          <input
            key={period}
            type="month"
            defaultValue={period.slice(0, 7)}
            onBlur={(event) => {
              const month = event.currentTarget.value;
              if (!month) event.currentTarget.value = period.slice(0, 7);
              else if (month !== period.slice(0, 7))
                setParams({ ...Object.fromEntries(params), month });
            }}
          />
        </label>
      )}
    </div>
  );
  const workspace = (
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
          {allowed && <PrivacyToggle onToggle={privacy.toggle} />}
          {allowed && (
            <span id="home-privacy-help" hidden>
              Oculta importes y gráficos en todo Home. Los formularios de
              edición y las descargas conservan los valores necesarios.
            </span>
          )}
          <a
            className="home-header-link"
            aria-label="Ayuda"
            title="Ayuda"
            href={
              helpTopics[current]
                ? `/auth/help/home#${helpTopics[current]}`
                : '/auth/help?section=home'
            }
          >
            <Icon name="help" />
          </a>
          <details
            className="home-account-menu"
            onKeyDown={(event) => {
              if (event.key === 'Escape' && event.currentTarget.open) {
                event.currentTarget.open = false;
                event.currentTarget.querySelector('summary')?.focus();
              }
            }}
          >
            <summary aria-label="Opciones de cuenta" title="Opciones de cuenta">
              <Icon name="person" />
            </summary>
            <div>
              <a href="/auth/?view=profile&return=home">Mi cuenta</a>
              <SelectField
                label="Apariencia"
                value={theme}
                onChange={(event) => setTheme(event.currentTarget.value)}
              >
                <option value="system">Sistema</option>
                <option value="light">Claro</option>
                <option value="dark">Oscuro</option>
              </SelectField>
            </div>
          </details>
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
        ) : !snapshot || !data || loadedView !== current ? (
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
            {current === 'start' ? (
              <Dashboard
                snapshot={snapshot}
                name={
                  (family?.represented?.name ?? account?.name ?? 'familia')
                    .trim()
                    .split(/\s+/)[0] || 'familia'
                }
                filters={filterControls}
                finances={
                  loadedDashboardFinance === dashboardFinanceKey
                    ? 'ready'
                    : error
                      ? 'error'
                      : 'loading'
                }
                edit={edit}
                onToggle={privacy.toggle}
                sectionUrl={sectionUrl}
              />
            ) : (
              <div className="home-toolbar">
                <h1>{title}</h1>
                {!['recipes', 'shopping', 'settings'].includes(current) &&
                  filterControls}
              </div>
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
                  {privacy.hidden ? (
                    <Button
                      variant="secondary"
                      onClick={() => setExportOpen(true)}
                    >
                      Exportar mes en CSV
                    </Button>
                  ) : (
                    <a
                      href={api.homeLedgerUrl(period, {
                        country,
                        currency: selectedCurrency,
                      })}
                    >
                      Exportar mes en CSV
                    </a>
                  )}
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
                              <Amount
                                value={cents(month.income)}
                                currency={month.currency}
                              />
                            </td>
                            <td>
                              <Amount
                                value={cents(month.expenses)}
                                currency={month.currency}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </Panel>
                  <Panel>
                    <h2>Gastos por categoría</h2>
                    {snapshot.byCategory.length ? (
                      <ul className="home-list">
                        {(privacy.hidden
                          ? [...snapshot.byCategory].sort(
                              (a, b) =>
                                a.name.localeCompare(b.name) ||
                                a.country.localeCompare(b.country) ||
                                a.currency.localeCompare(b.currency),
                            )
                          : snapshot.byCategory
                        ).map((row) => (
                          <li
                            key={`${row.category_id}-${row.country}-${row.currency}`}
                          >
                            {row.name} ·{' '}
                            {countryNames[
                              row.country as keyof typeof countryNames
                            ] ?? row.country}{' '}
                            ·{' '}
                            <Amount
                              value={cents(row.amount)}
                              currency={row.currency}
                            />
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>No hay gastos para este periodo.</p>
                    )}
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
                  <div
                    className={`home-cards ${['accounts', 'movements', 'transfers', 'debts', 'bills'].includes(group) ? 'home-finance-list' : ''}`}
                  >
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
                              : String(item.quantity ?? '').replace(
                                  '.',
                                  ',',
                                )}{' '}
                            {text(item.unit)}
                          </label>
                        ) : (
                          <h3>
                            {group === 'accounts' && <Icon name="folder" />}
                            {group === 'movements' && (
                              <Icon
                                name={item.kind === 'income' ? 'plus' : 'tag'}
                              />
                            )}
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
                      onCancel={() => setDialog(undefined)}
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
      {exportOpen && (
        <ConfirmDialog
          title="Exportar movimientos"
          message="El archivo CSV contiene los importes reales aunque estén ocultos en pantalla."
          confirmLabel="Descargar CSV"
          onClose={() => setExportOpen(false)}
          onConfirm={() => {
            window.location.assign(
              api.homeLedgerUrl(period, {
                country,
                currency: selectedCurrency,
              }),
            );
          }}
        />
      )}
    </div>
  );
  return (
    <FinancialPrivacy.Provider value={privacy.hidden}>
      {workspace}
    </FinancialPrivacy.Provider>
  );
}
