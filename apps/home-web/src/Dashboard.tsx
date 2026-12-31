import { Button } from '@photos/ui/Button';
import { Feedback } from '@photos/ui/Feedback';
import { Icon, type IconName } from '@photos/ui/Icon';
import { Panel } from '@photos/ui/Panel';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  api,
  cents,
  countryNames,
  type Item,
  itemCurrency,
  type Snapshot,
  today,
} from './client';
import styles from './Dashboard.module.css';
import { Amount, FinancialProgress, PrivacyToggle } from './FinancialPrivacy';
import { type Group, mealSlots } from './RecordForm';

const dateLabel = new Intl.DateTimeFormat('es', {
  dateStyle: 'medium',
  timeZone: 'UTC',
});
const byDate = (key: 'day' | 'due') => (left: Item, right: Item) =>
  String(left[key]).localeCompare(String(right[key]));
const date = (value: unknown) => String(value).slice(0, 10);
const shortDate = (value: unknown) =>
  dateLabel.format(new Date(`${date(value)}T12:00:00Z`));

export function RecipeImage({
  recipe,
  className = 'home-recipe-image',
}: {
  recipe: Item;
  className?: string;
}) {
  const source =
    recipe.has_image === true
      ? api.homeRecipeImageUrl(recipe.id)
      : typeof recipe.picture_id === 'string'
        ? api.mediaUrl(recipe.picture_id, 'thumbnail')
        : undefined;
  return source ? (
    <img className={className} src={source} alt="" loading="lazy" />
  ) : null;
}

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
      <h3>
        <Icon name={icon} />
        {title}
      </h3>
      <div>{children}</div>
      <Link to={to}>{action}</Link>
    </Panel>
  );
}

export function Dashboard({
  snapshot,
  name,
  filters,
  finances,
  edit,
  onToggle,
  sectionUrl,
}: {
  snapshot: Snapshot;
  name: string;
  filters: ReactNode;
  finances: 'loading' | 'ready' | 'error';
  edit(group: Group, item?: Partial<Item>): void;
  onToggle(): void;
  sectionUrl(view: string): string;
}) {
  const moment = today();
  const { data, attention, goalTotals } = snapshot;
  const meals = data.meals
    .filter((meal) => date(meal.day) >= moment)
    .sort(byDate('day'));
  const mealsToday = meals.filter((meal) => date(meal.day) === moment);
  const comingMeals = meals
    .filter((meal) => date(meal.day) > moment)
    .slice(0, 3);
  const purchases = data.shopping_items
    .filter((item) => !item.bought)
    .slice(0, 4);
  const bills = data.bills
    .filter((bill) => !bill.paid)
    .sort(byDate('due'))
    .slice(0, 4);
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
        <h1>Hola, {name}</h1>
        <p>
          {new Intl.DateTimeFormat('es', { dateStyle: 'full' }).format(
            new Date(),
          )}
        </p>
        <div className={styles.actions}>
          <Button onClick={() => edit('movements')}>
            <Icon name="plus" />
            Registrar movimiento
          </Button>
          <Button variant="secondary" onClick={() => edit('meals')}>
            Planificar comida
          </Button>
        </div>
      </header>
      <section aria-labelledby="home-daily">
        <h2 id="home-daily">Hoy en casa</h2>
        <div className={styles.grid}>
          <DailyCard
            title="Menú de hoy"
            icon="calendar"
            to="/?view=meals"
            action="Ver planificación"
          >
            {mealsToday.length ? (
              <ul className={styles.rows}>
                {mealsToday.map((meal) => {
                  const recipe = data.recipes.find(
                    ({ id }) => id === meal.recipe_id,
                  );
                  return (
                    <li key={meal.id} className={styles.meal}>
                      {recipe && (
                        <RecipeImage
                          recipe={recipe}
                          className={styles.thumbnail}
                        />
                      )}
                      <div>
                        <small>
                          {mealSlots[meal.slot as keyof typeof mealSlots] ??
                            'Comida'}
                        </small>
                        <strong>{String(meal.title)}</strong>
                        {meal.servings ? (
                          <small>{String(meal.servings)} raciones</small>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p>Todavía no hay comidas para hoy.</p>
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
            title="Compras pendientes"
            icon="check"
            to="/?view=shopping"
            action="Abrir compras"
          >
            {purchases.length ? (
              <ul className={styles.rows}>
                {purchases.map((item) => (
                  <li key={item.id}>
                    <strong>{String(item.name)}</strong>
                    <small>
                      {[
                        String(item.quantity ?? '').replace('.', ','),
                        item.unit,
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    </small>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No hay productos pendientes.</p>
            )}
            {attention && attention.shopping > purchases.length && (
              <small>{attention.shopping} productos pendientes en total</small>
            )}
          </DailyCard>
          <DailyCard
            title="Próximos pagos"
            icon="document"
            to="/?view=bills"
            action="Ver facturas"
          >
            {bills.length ? (
              <ul className={styles.rows}>
                {bills.map((bill) => (
                  <li key={bill.id} className={styles.between}>
                    <div>
                      <strong>{String(bill.name)}</strong>
                      <small>
                        {date(bill.due) < moment ? 'Vencida · ' : ''}
                        {shortDate(bill.due)}
                      </small>
                    </div>
                    {bill.amount == null ? (
                      <small>Importe por confirmar</small>
                    ) : (
                      <Amount
                        value={cents(bill.amount)}
                        currency={itemCurrency(bill, snapshot.currency)}
                      />
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No hay facturas pendientes.</p>
            )}
            {attention && attention.pending > bills.length && (
              <small>{attention.pending} facturas pendientes en total</small>
            )}
          </DailyCard>
          <DailyCard
            title="Agenda"
            icon="calendar"
            to="/?view=calendar"
            action="Ver calendario"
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
          <PrivacyToggle onToggle={onToggle} />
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
                const budget = budgets.find(matches);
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
                    <p>Saldo acumulado</p>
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
                    <p>
                      {budget ? (
                        <>
                          Presupuesto disponible{' '}
                          <Amount
                            value={cents(budget.amount)}
                            currency={currency}
                          />
                        </>
                      ) : (
                        'Sin presupuesto configurado'
                      )}
                    </p>
                    <Link to={sectionUrl('accounts')}>Ver cuentas</Link>
                  </Panel>
                );
              })}
            </div>
            {!dimensions.length && (
              <p>No hay saldos ni movimientos para estos filtros.</p>
            )}
            <div className={styles.grid}>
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
