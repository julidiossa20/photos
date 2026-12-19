import { ApiError } from '@photos/api-client';
import { applicationDetails, type FamilyStatus } from '@photos/shared';
import { AppSwitcher } from '@photos/ui/AppSwitcher';
import { Button } from '@photos/ui/Button';
import { Dialog } from '@photos/ui/Dialog';
import { Feedback } from '@photos/ui/Feedback';
import { Icon, type IconName } from '@photos/ui/Icon';
import { InputField } from '@photos/ui/InputField';
import { Panel } from '@photos/ui/Panel';
import { useAppearance } from '@photos/ui/useAppearance';
import { type FormEvent, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  api,
  cents,
  type Item,
  json,
  message,
  money,
  type Snapshot,
  today,
} from './client';
import {
  type Group,
  labels,
  mealSlots,
  recordName,
  RecordForm,
} from './RecordForm';

const sections = [
  ['start', 'Inicio', 'albums'],
  ['meals', 'Menús', 'calendar'],
  ['recipes', 'Recetas', 'archive'],
  ['shopping', 'Compras', 'check'],
  ['money', 'Gastos e ingresos', 'tag'],
  ['bills', 'Facturas', 'clock'],
  ['budgets', 'Presupuestos', 'settings'],
  ['goals', 'Metas', 'favorite'],
  ['calendar', 'Calendario', 'calendar'],
  ['settings', 'Configuración', 'settings'],
] as const satisfies readonly (readonly [string, string, IconName])[];
const groups: Record<string, Group[]> = {
  meals: ['meals'],
  recipes: ['recipes'],
  shopping: ['shopping_lists', 'shopping_items'],
  money: ['movements', 'categories'],
  bills: ['bills'],
  budgets: ['budgets'],
  goals: ['goals', 'contributions'],
  calendar: ['events'],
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

type DialogState =
  | { kind: 'edit'; group: Group; item?: Partial<Item> }
  | { kind: 'remove'; group: Group; item: Item }
  | { kind: 'pay'; item: Item }
  | { kind: 'copy' }
  | { kind: 'generate'; list: Item };
function Percent({ value, total }: { value: bigint; total: bigint }) {
  const ratio = total > 0n ? (value * 100n) / total : 0n;
  return (
    <div>
      <progress
        aria-label="Progreso"
        max={100}
        value={Number(ratio > 100n ? 100n : ratio)}
      />{' '}
      <span>{ratio.toString()} %</span>
    </div>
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
function Dashboard({
  snapshot,
  edit,
}: {
  snapshot: Snapshot;
  edit(group: Group, item?: Partial<Item>): void;
}) {
  const { data, currency, byCategory, goalTotals } = snapshot;
  const period = snapshot.summary.at(-1);
  const spent = cents(period?.expenses);
  const planned = data.budgets.reduce(
    (sum, item) => sum + cents(item.amount),
    0n,
  );
  const pending = data.bills.filter((item) => !item.paid);
  const moment = today();
  const nextMeals = data.meals.filter((item) => smallDate(item.day) >= moment);
  const metrics = [
    ['Gastos del mes', money(spent, currency)],
    ['Ingresos del mes', money(cents(period?.income), currency)],
    ['Saldo mensual', money(cents(period?.income) - spent, currency)],
    [
      'Presupuesto disponible',
      data.budgets.length
        ? money(
            planned -
              byCategory
                .filter((category) =>
                  data.budgets.some(
                    (item) => item.category_id === category.category_id,
                  ),
                )
                .reduce((sum, category) => sum + cents(category.amount), 0n),
            currency,
          )
        : 'Sin presupuesto',
    ],
  ];
  return (
    <div className="home-section">
      <dl className="home-metrics">
        {metrics.map(([label, value]) => (
          <Panel key={label}>
            <dt>{label}</dt>
            <dd className="home-value">{value}</dd>
          </Panel>
        ))}
      </dl>
      <div className="home-panels">
        <Panel>
          <h2>Menú de hoy</h2>
          <ShortList
            items={nextMeals
              .filter((item) => smallDate(item.day) === moment)
              .map((item) => `${slot(item.slot)} · ${item.title}`)}
            empty="Todavía no hay comidas para hoy."
          />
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
          <h2>Facturas por pagar</h2>
          <ShortList
            items={pending
              .slice(0, 6)
              .map(
                (item) =>
                  `${item.due} · ${item.name} · ${money(cents(item.amount), currency)}`,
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
      </div>
      <div className="home-actions">
        <Button onClick={() => edit('movements')}>Registrar movimiento</Button>
        <Button variant="secondary" onClick={() => edit('meals')}>
          Planificar comida
        </Button>
        <Button variant="secondary" onClick={() => edit('bills')}>
          Añadir factura
        </Button>
      </div>
    </div>
  );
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
  const [range, setRange] = useState('month');
  const [selected, setSelected] = useState(today());
  const month = period.slice(0, 7);
  const anchor = selected.startsWith(month) ? selected : period;
  const days = (
    range === 'day'
      ? [anchor]
      : Array.from({ length: range === 'week' ? 7 : 31 }, (_, index) =>
          offset(range === 'week' ? anchor : period, index),
        )
  ).filter((date) => date.startsWith(month));
  const { data } = snapshot;
  return (
    <>
      <div className="home-actions">
        <label>
          Vista{' '}
          <select
            value={range}
            onChange={(event) => setRange(event.currentTarget.value)}
          >
            <option value="day">Día</option>
            <option value="week">Semana</option>
            <option value="month">Mes</option>
          </select>
        </label>
        {range !== 'month' && (
          <label>
            Fecha{' '}
            <input
              type="date"
              value={anchor}
              min={period}
              max={`${month}-31`}
              onChange={(event) => setSelected(event.currentTarget.value)}
            />
          </label>
        )}
      </div>
      <div className="home-calendar">
        {days.map((date) => {
          const meals = data.meals.filter(
            (item) => smallDate(item.day) === date,
          );
          return (
            <article key={date}>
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
                <ShortList
                  empty="Sin eventos"
                  items={[
                    ...data.events
                      .filter((item) => smallDate(item.day) === date)
                      .map(recordName),
                    ...data.bills
                      .filter((item) => smallDate(item.due) === date)
                      .map((item) => `Factura · ${item.name}`),
                    ...data.goals
                      .filter((item) => smallDate(item.due) === date)
                      .map((item) => `Meta · ${item.name}`),
                  ]}
                />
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
  const { currency, data, byCategory, goalTotals } = snapshot;
  const recipe = data.recipes.find((row) => row.id === item.recipe_id);
  const category = data.categories.find((row) => row.id === item.category_id);
  const total = cents(item.target);
  const saved = cents(
    goalTotals.find(({ goal_id }) => goal_id === item.id)?.amount,
  );
  const used = cents(
    byCategory.find(({ category_id }) => category_id === item.category_id)
      ?.amount,
  );
  if (group === 'recipes')
    return (
      <>
        {typeof item.picture_id === 'string' && (
          <img
            src={api.mediaUrl(item.picture_id, 'thumbnail')}
            alt=""
            loading="lazy"
          />
        )}
        <p>{item.description as string}</p>
        <p>
          {String(item.servings)} raciones
          {item.minutes ? ` · ${item.minutes} minutos` : ''}
        </p>
        <Ingredients recipe={item} />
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
          {smallDate(item.day)} · {item.kind === 'income' ? 'Ingreso' : 'Gasto'}{' '}
          · <strong>{money(value, currency)}</strong>
          {category ? ` · ${recordName(category)}` : ''}
        </p>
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
        <p>{text(item.description)}</p>
      </>
    );
  if (group === 'contributions')
    return (
      <p>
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
  state: Exclude<DialogState, { kind: 'edit' } | { kind: 'remove' }>;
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
  const current = params.get('view') ?? 'start';
  const period = `${params.get('month') ?? today().slice(0, 7)}-01`;
  const query = params.get('q') ?? '';
  const [family, setFamily] = useState<FamilyStatus>();
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState<DialogState>();
  const [list, setList] = useState('');
  const [revision, reload] = useState(0);
  const [locked, setLocked] = useState(false);
  const [recipeQuery, setRecipeQuery] = useState('');
  const [mealFavorites, setMealFavorites] = useState(false);
  const [moneyType, setMoneyType] = useState('');
  const [category, setCategory] = useState('');
  const [billState, setBillState] = useState('pending');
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
      },
      (failure) => {
        if (request.signal.aborted) return;
        if (failure instanceof ApiError && failure.status === 401)
          window.location.replace('/auth/');
        else setError(message(failure));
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
  }, []);
  const allowed = family?.applications?.includes('home');
  // biome-ignore lint/correctness/useExhaustiveDependencies: Mutations reload the current period.
  useEffect(() => {
    if (!allowed) return;
    const request = new AbortController();
    const values = new URLSearchParams({
      month: period,
      ...(query ? { q: query } : {}),
    });
    void api.home<Snapshot>(`?${values}`, {}, request.signal).then(
      (value) => {
        if (!request.signal.aborted) {
          setSnapshot(value);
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
  }, [allowed, period, query, revision]);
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
  return (
    <>
      <header className="home-header">
        <Link to="/">
          <strong>Home</strong>
        </Link>
        <div className="home-actions">
          {family?.represented && <span>Como {family.represented.name}</span>}
          <AppSwitcher
            current="home"
            destinations={applications.map((id) => ({
              id,
              ...applicationDetails[id],
            }))}
          />
          <a href="/auth/">Cuenta</a>
          <a href="/help/home">Ayuda</a>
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
        <nav className="home-nav" aria-label="Home">
          {sections
            .filter(([key]) => key !== 'settings' || family?.admin)
            .map(([key, label, icon]) => (
              <Link
                aria-current={key === current ? 'page' : undefined}
                key={key}
                to={`/?view=${key}&month=${period.slice(0, 7)}`}
              >
                <Icon name={icon} />
                {label}
              </Link>
            ))}
        </nav>
      )}
      <main className="home-main">
        {error && <Feedback error>{error}</Feedback>}
        {!allowed ? (
          <Panel>
            <h1>Home</h1>
            <p>
              {family
                ? 'Tu cuenta no tiene acceso a Home.'
                : 'Consulta tu cuenta para abrir Home.'}
            </p>
            <a href="/auth/">Ir a Authentication</a>
          </Panel>
        ) : !snapshot || !data ? (
          <Feedback>Cargando el hogar…</Feedback>
        ) : (
          <>
            <div className="home-toolbar">
              <h1>{title}</h1>
              <label>
                Periodo{' '}
                <input
                  type="month"
                  value={period.slice(0, 7)}
                  onChange={(event) => {
                    if (event.currentTarget.value)
                      setParams({
                        ...Object.fromEntries(params),
                        month: event.currentTarget.value,
                      });
                  }}
                />
              </label>
            </div>
            {current === 'start' && (
              <Dashboard snapshot={snapshot} edit={edit} />
            )}
            {['calendar', 'meals'].includes(current) && (
              <Calendar
                snapshot={snapshot}
                period={period}
                edit={edit}
                mode={current === 'meals' ? 'meals' : 'calendar'}
              />
            )}
            {current === 'meals' && (
              <div className="home-actions">
                <Button
                  variant="secondary"
                  onClick={() => setDialog({ kind: 'copy' })}
                >
                  Copiar menú por fechas
                </Button>
                <label className="home-check">
                  <input
                    type="checkbox"
                    checked={mealFavorites}
                    onChange={(event) =>
                      setMealFavorites(event.currentTarget.checked)
                    }
                  />{' '}
                  Solo favoritas
                </label>
              </div>
            )}
            {current === 'recipes' && (
              <InputField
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
                  onChange={(event) => setBillState(event.currentTarget.value)}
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
                    <InputField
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
                  <a href={api.homeLedgerUrl(period)}>Exportar mes en CSV</a>
                </div>
                <div className="home-panels">
                  <Panel>
                    <h2>Evolución mensual</h2>
                    <table className="home-table">
                      <thead>
                        <tr>
                          <th>Mes</th>
                          <th>Ingresos</th>
                          <th>Gastos</th>
                        </tr>
                      </thead>
                      <tbody>
                        {snapshot.summary.map((month) => (
                          <tr key={month.month}>
                            <th>{month.month}</th>
                            <td>
                              {money(cents(month.income), snapshot.currency)}
                            </td>
                            <td>
                              {money(cents(month.expenses), snapshot.currency)}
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
                          `${row.name} · ${money(cents(row.amount), snapshot.currency)}`,
                      )}
                      empty="No hay gastos para este periodo."
                    />
                  </Panel>
                </div>
              </>
            )}
            {current === 'settings' && family?.admin && (
              <Panel>
                <h2>Moneda del hogar</h2>
                <p>Configúrala antes de registrar importes.</p>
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
                      {[
                        'COP',
                        'EUR',
                        'USD',
                        'MXN',
                        'ARS',
                        'CLP',
                        'PEN',
                        'GBP',
                      ].map((code) => (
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
                      Añadir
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
                    <Panel>
                      <p>Todavía no hay registros para esta vista.</p>
                    </Panel>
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
                            <Button
                              variant="secondary"
                              onClick={() =>
                                edit('contributions', { goal_id: item.id })
                              }
                            >
                              Añadir aportación
                            </Button>
                          )}
                          {!(
                            (group === 'bills' && item.paid) ||
                            (group === 'movements' && item.bill_id)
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
                                {group === 'movements' ? 'Anular' : 'Retirar'}
                              </Button>
                            </>
                          )}
                        </div>
                      </Panel>
                    ))}
                  </div>
                </section>
              );
            })}
            {dialog && (
              <Dialog
                title={
                  dialog.kind === 'edit'
                    ? dialog.item?.id
                      ? 'Editar registro'
                      : 'Nuevo registro'
                    : dialog.kind === 'remove'
                      ? 'Confirmar retirada'
                      : dialog.kind === 'pay'
                        ? 'Registrar pago'
                        : dialog.kind === 'copy'
                          ? 'Copiar planificación'
                          : 'Generar compras'
                }
                onClose={() => setDialog(undefined)}
                wide
              >
                {dialog.kind === 'edit' ? (
                  <RecordForm
                    group={dialog.group}
                    item={dialog.item}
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
                ) : dialog.kind === 'remove' ? (
                  <div className="home-fields">
                    <p>
                      Se retirará «{cardName(dialog.group, dialog.item)}» de
                      esta vista.
                    </p>
                    {error && <Feedback error>{error}</Feedback>}
                    <Button
                      variant="danger"
                      disabled={locked}
                      onClick={() =>
                        void quick(`/${dialog.group}/${dialog.item.id}`, {
                          method: 'DELETE',
                        })
                      }
                    >
                      Retirar registro
                    </Button>
                  </div>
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
                        json('POST', values),
                      )
                    }
                  />
                )}
              </Dialog>
            )}
          </>
        )}
      </main>
    </>
  );
}
