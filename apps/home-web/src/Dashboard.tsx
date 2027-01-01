import { Button, ButtonLink } from '@photos/ui/Button';
import { ContextMenu } from '@photos/ui/ContextMenu';
import { Feedback } from '@photos/ui/Feedback';
import { Icon, type IconName } from '@photos/ui/Icon';
import { Panel } from '@photos/ui/Panel';
import { StatusBadge } from '@photos/ui/StatusBadge';
import type { ReactNode } from 'react';
import {
  cents,
  countryNames,
  type Item,
  itemCurrency,
  json,
  type Snapshot,
  today,
} from './client';
import { RecipeImage } from './components/views/RecipePhoto';
import styles from './Dashboard.module.css';
import { Amount, FinancialProgress, PrivacyToggle } from './FinancialPrivacy';
import { type Group, mealSlots } from './RecordForm';
import {
  billStatus,
  billStatusLabels,
  billStatusTones,
} from './utils/billStatus';
import { shoppingItemBody } from './utils/shoppingMerge';

const dateLabel = new Intl.DateTimeFormat('es', {
  dateStyle: 'medium',
  timeZone: 'UTC',
});
const byDate = (key: 'day' | 'due') => (left: Item, right: Item) =>
  String(left[key]).localeCompare(String(right[key]));
const date = (value: unknown) => String(value).slice(0, 10);
const shortDate = (value: unknown) =>
  dateLabel.format(new Date(`${date(value)}T12:00:00Z`));
const slotOrder = Object.keys(mealSlots);
const slotName = (meal: Item) =>
  mealSlots[meal.slot as keyof typeof mealSlots] ?? 'Comida';
const quantity = (item: Item) =>
  [
    item.quantity === null || item.quantity === undefined
      ? ''
      : String(item.quantity).replace('.', ','),
    item.unit,
  ]
    .filter(Boolean)
    .join(' ');

function DailyCard({
  title,
  icon,
  children,
  to,
  action,
}: {
  title: string;
  icon: IconName;
  children: ReactNode;
  to: string;
  action: string;
}) {
  return (
    <Panel className={styles.card}>
      <header>
        <h3>
          <Icon name={icon} />
          {title}
        </h3>
        <ButtonLink to={to} variant="subtle">
          {action}
          <Icon name="next" />
        </ButtonLink>
      </header>
      <div>{children}</div>
    </Panel>
  );
}

export function Dashboard({
  snapshot,
  name,
  filters,
  finances,
  locked,
  edit,
  quick,
  onToggle,
  sectionUrl,
}: {
  snapshot: Snapshot;
  name: string;
  filters: ReactNode;
  finances: 'loading' | 'ready' | 'error';
  locked: boolean;
  edit(group: Group, item?: Partial<Item>): void;
  quick(path: `/${string}`, options: RequestInit): Promise<void>;
  onToggle(): void;
  sectionUrl(view: string): string;
}) {
  const moment = today();
  const { data, attention, goalTotals } = snapshot;
  const meals = data.meals
    .filter((meal) => date(meal.day) >= moment)
    .sort(byDate('day'));
  const mealsToday = meals
    .filter((meal) => date(meal.day) === moment)
    .sort(
      (a, b) =>
        slotOrder.indexOf(String(a.slot)) - slotOrder.indexOf(String(b.slot)),
    );
  const featuredMeal =
    mealsToday.find((meal) => meal.slot === 'lunch') ?? mealsToday[0];
  const featuredRecipe = data.recipes.find(
    ({ id }) => id === featuredMeal?.recipe_id,
  );
  const otherMeals = mealsToday.filter((meal) => meal !== featuredMeal);
  const comingMeals = meals
    .filter((meal) => date(meal.day) > moment)
    .slice(0, 3);
  // Pending products first; items checked here stay visible, crossed out.
  const purchases = [...data.shopping_items]
    .sort((a, b) => Number(Boolean(a.bought)) - Number(Boolean(b.bought)))
    .slice(0, 5);
  const bills = data.bills
    .filter((bill) => !bill.paid)
    .sort(byDate('due'))
    .slice(0, 4);
  const [nextBill, ...laterBills] = bills;
  const events = data.events
    .filter((event) => date(event.day) >= moment)
    .sort(byDate('day'))
    .slice(0, 4);
  const balances =
    snapshot.balancesByCountry ??
    snapshot.balances.map((row) => ({ ...row, country: '' }));
  const latest = snapshot.summary.at(-1)?.month;
  const flows =
    snapshot.summaryByCountry ??
    snapshot.summary
      .filter((row) => row.month === latest)
      .map((row) => ({ ...row, country: '' }));
  const budgets =
    snapshot.availableByCountry ??
    snapshot.available.map((row) => ({ ...row, country: '' }));
  const dimensions = [
    ...new Map(
      [...balances, ...flows, ...budgets].map(({ country, currency }) => [
        `${country}:${currency}`,
        { country, currency },
      ]),
    ).values(),
  ].sort(
    (a, b) =>
      a.country.localeCompare(b.country) ||
      a.currency.localeCompare(b.currency),
  );
  return (
    <div className={styles.dashboard}>
      <header className={styles.intro}>
        <div>
          <h1>Hola, {name}</h1>
          <p>
            {new Intl.DateTimeFormat('es', { dateStyle: 'full' }).format(
              new Date(),
            )}
          </p>
        </div>
        <div className={styles.actions}>
          <Button onClick={() => edit('movements')}>
            <Icon name="plus" />
            Registrar movimiento
          </Button>
          <Button variant="secondary" onClick={() => edit('meals')}>
            <Icon name="calendar" />
            Planificar comida
          </Button>
          <ContextMenu
            label="Más acciones"
            actions={[
              {
                label: 'Añadir a la compra',
                icon: 'check',
                onSelect: () => edit('shopping_items'),
              },
              {
                label: 'Nueva factura',
                icon: 'document',
                onSelect: () => edit('bills'),
              },
              {
                label: 'Nuevo evento',
                icon: 'clock',
                onSelect: () => edit('events'),
              },
            ]}
          />
        </div>
      </header>
      <section aria-labelledby="home-daily">
        <h2 id="home-daily">Hoy en casa</h2>
        <div className={styles.grid}>
          <DailyCard
            title="Menú de hoy"
            icon="calendar"
            to="/?view=meals"
            action="Menús"
          >
            {featuredMeal ? (
              <article className={styles.featured}>
                {featuredRecipe ? (
                  <RecipeImage
                    recipe={featuredRecipe}
                    className={styles.cover}
                    placeholder
                  />
                ) : (
                  <span className={styles.cover} aria-hidden="true">
                    <Icon name="photos" />
                  </span>
                )}
                <div>
                  <strong>{String(featuredMeal.title)}</strong>
                  <small>
                    {slotName(featuredMeal)}
                    {featuredMeal.servings
                      ? ` · ${String(featuredMeal.servings)} personas`
                      : ''}
                  </small>
                </div>
              </article>
            ) : (
              <p>Todavía no hay comidas para hoy.</p>
            )}
            {otherMeals.length > 0 && (
              <ul className={styles.rows}>
                {otherMeals.map((meal) => (
                  <li key={meal.id}>
                    <small>{slotName(meal)}</small>
                    <strong>{String(meal.title)}</strong>
                  </li>
                ))}
              </ul>
            )}
            {comingMeals.length > 0 && (
              <>
                <h4>Próximas comidas</h4>
                <ul className={styles.rows}>
                  {comingMeals.map((meal) => (
                    <li key={meal.id}>
                      <strong>{String(meal.title)}</strong>
                      <small>{shortDate(meal.day)}</small>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </DailyCard>
          <DailyCard
            title="Compras"
            icon="check"
            to="/?view=shopping"
            action="Ver lista"
          >
            {purchases.length ? (
              <ul className={styles.checklist}>
                {purchases.map((item) => (
                  <li key={item.id} data-bought={Boolean(item.bought)}>
                    <label>
                      <input
                        type="checkbox"
                        className="home-round-check"
                        checked={Boolean(item.bought)}
                        disabled={locked}
                        onChange={() =>
                          void quick(
                            `/shopping_items/${item.id}`,
                            json(
                              'PATCH',
                              shoppingItemBody(item, { bought: !item.bought }),
                            ),
                          )
                        }
                      />
                      <span>
                        <strong>{String(item.name)}</strong>
                        {quantity(item) && <small>{quantity(item)}</small>}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No hay productos pendientes.</p>
            )}
            {attention &&
              attention.shopping >
                purchases.filter((item) => !item.bought).length && (
                <small>
                  {attention.shopping} productos pendientes en total
                </small>
              )}
          </DailyCard>
          <DailyCard
            title="Próximo pago"
            icon="document"
            to="/?view=bills"
            action="Facturas"
          >
            {nextBill ? (
              <div className={styles.payment}>
                <strong className={styles.paymentName}>
                  {String(nextBill.name)}
                </strong>
                <span>Vence el {shortDate(nextBill.due)}</span>
                <span className={styles.paymentAmount}>
                  {nextBill.amount == null ? (
                    'Importe por confirmar'
                  ) : (
                    <Amount
                      value={cents(nextBill.amount)}
                      currency={itemCurrency(nextBill, snapshot.currency)}
                    />
                  )}
                </span>
                <StatusBadge tone={billStatusTones[billStatus(nextBill)]}>
                  {billStatusLabels[billStatus(nextBill)]}
                </StatusBadge>
              </div>
            ) : (
              <p>No hay facturas pendientes.</p>
            )}
            {laterBills.length > 0 && (
              <ul className={styles.rows}>
                {laterBills.map((bill) => (
                  <li key={bill.id} className={styles.between}>
                    <div>
                      <strong>{String(bill.name)}</strong>
                      <small>{shortDate(bill.due)}</small>
                    </div>
                    {bill.amount == null ? (
                      <small>Por confirmar</small>
                    ) : (
                      <Amount
                        value={cents(bill.amount)}
                        currency={itemCurrency(bill, snapshot.currency)}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
            {attention && attention.pending > bills.length && (
              <small>{attention.pending} facturas pendientes en total</small>
            )}
          </DailyCard>
          <DailyCard
            title="Agenda"
            icon="calendar"
            to="/?view=calendar"
            action="Calendario"
          >
            {events.length ? (
              <ul className={styles.rows}>
                {events.map((event) => (
                  <li key={event.id}>
                    <strong>{String(event.title)}</strong>
                    <small>{shortDate(event.day)}</small>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No hay eventos próximos.</p>
            )}
          </DailyCard>
        </div>
      </section>
      <section className={styles.finances} aria-labelledby="home-finances">
        <div className={styles.between}>
          <h2 id="home-finances">Mis finanzas</h2>
          <div className={styles.actions}>
            <ButtonLink to={sectionUrl('accounts')} variant="subtle">
              Ver cuentas
              <Icon name="next" />
            </ButtonLink>
            <PrivacyToggle onToggle={onToggle} />
          </div>
        </div>
        {filters}
        {finances === 'loading' && (
          <Feedback>Cargando los importes del periodo…</Feedback>
        )}
        {finances === 'error' && (
          <Feedback error>
            No se pudieron consultar las finanzas para estos filtros.
          </Feedback>
        )}
        {finances === 'ready' && (
          <>
            <div className={styles.grid}>
              {dimensions.map(({ country, currency }) => {
                const matches = (entry: {
                  country: string;
                  currency: string;
                }) => entry.country === country && entry.currency === currency;
                const balance = balances.find(matches);
                const flow = flows.find(matches);
                const income = cents(flow?.income);
                const expenses = cents(flow?.expenses);
                return (
                  <Panel
                    key={`${country}:${currency}`}
                    className={styles.balance}
                  >
                    <h3>
                      {countryNames[country as keyof typeof countryNames] ??
                        (country || currency)}
                      {country && ` · ${currency}`}
                    </h3>
                    <p>Saldo disponible</p>
                    {balance ? (
                      <strong className={styles.total}>
                        <Amount
                          value={cents(balance.amount)}
                          currency={currency}
                        />
                      </strong>
                    ) : (
                      <p>Sin saldo registrado.</p>
                    )}
                    <dl className={styles.metrics}>
                      <div>
                        <dt>Ingresos</dt>
                        <dd>
                          <Amount value={income} currency={currency} />
                        </dd>
                      </div>
                      <div>
                        <dt>Gastos</dt>
                        <dd>
                          <Amount value={expenses} currency={currency} />
                        </dd>
                      </div>
                      <div>
                        <dt>Resultado del periodo</dt>
                        <dd>
                          <Amount
                            value={income - expenses}
                            currency={currency}
                          />
                        </dd>
                      </div>
                    </dl>
                  </Panel>
                );
              })}
            </div>
            {!dimensions.length && (
              <p>No hay saldos ni movimientos para estos filtros.</p>
            )}
            <div className={styles.grid}>
              <DailyCard
                title="Presupuestos"
                icon="settings"
                to={sectionUrl('budgets')}
                action="Presupuestos"
              >
                {budgets.length ? (
                  <ul className={styles.rows}>
                    {budgets.map((budget) => (
                      <li
                        key={`${budget.country}:${budget.currency}`}
                        className={styles.between}
                      >
                        <small>
                          Disponible
                          {budget.country
                            ? ` · ${countryNames[budget.country as keyof typeof countryNames] ?? budget.country}`
                            : ''}
                        </small>
                        <strong>
                          <Amount
                            value={cents(budget.amount)}
                            currency={budget.currency}
                          />
                        </strong>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>Sin presupuesto configurado para este periodo.</p>
                )}
              </DailyCard>
              <DailyCard
                title="Deudas"
                icon="clock"
                to={sectionUrl('debts')}
                action="Ver deudas"
              >
                <p>
                  {attention
                    ? attention.open_debts
                      ? `${attention.open_debts} deudas abiertas`
                      : 'No hay deudas abiertas para estos filtros.'
                    : 'No se pudo consultar el resumen de deudas.'}
                </p>
              </DailyCard>
              <DailyCard
                title="Metas de ahorro"
                icon="favorite"
                to={sectionUrl('goals')}
                action="Abrir metas"
              >
                {data.goals.length ? (
                  <ul className={styles.rows}>
                    {data.goals.slice(0, 4).map((goal) => (
                      <li key={goal.id}>
                        <strong>{String(goal.name)}</strong>
                        <FinancialProgress
                          value={cents(
                            goalTotals.find(
                              ({ goal_id }) => goal_id === goal.id,
                            )?.amount,
                          )}
                          total={cents(goal.target)}
                        />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>Aún no hay metas para estos filtros.</p>
                )}
              </DailyCard>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
