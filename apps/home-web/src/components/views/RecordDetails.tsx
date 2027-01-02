import { Icon } from '@photos/ui/Icon';
import { StatusBadge } from '@photos/ui/StatusBadge';
import { useContext } from 'react';
import {
  cents,
  type Item,
  itemCurrency,
  type Snapshot,
  today,
} from '../../client';
import {
  Amount,
  FinancialPrivacy,
  FinancialProgress,
  FinancialRate,
} from '../../FinancialPrivacy';
import { type Group, recordName } from '../../RecordForm';

import {
  billAmountState,
  billStatus,
  billStatusLabels,
  billStatusTones,
} from '../../utils/billStatus';
import { slot, smallDate, text } from '../../utils/homePresentation';
import { Ingredients } from '../pages/recipes/RecipeIngredients';
export function Details({
  group,
  item,
  snapshot,
}: {
  group: Group;
  item: Item;
  snapshot: Snapshot;
}) {
  const hidden = useContext(FinancialPrivacy);
  const value = item.amount == null ? 0n : cents(item.amount);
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
        {text(item.description) && (
          <p className="home-recipe-summary">{text(item.description)}</p>
        )}
        <p className="home-recipe-meta">
          <Icon name="person" />
          {String(item.servings)} raciones
          {item.minutes ? (
            <>
              <Icon name="clock" />
              {String(item.minutes)} min
            </>
          ) : null}
        </p>
        <Ingredients recipe={item} />
      </>
    );
  if (group === 'accounts')
    return (
      <>
        <p className="home-muted">
          {
            (
              { bank: 'Banco', cash: 'Efectivo', card: 'Tarjeta' } as Record<
                string,
                string
              >
            )[text(item.account_kind)]
          }
        </p>
        <p className="home-figure">
          <small>Saldo</small>
          <strong>
            <Amount value={cents(item.balance)} currency={currency} />
          </strong>
        </p>
        <p className="home-muted">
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
          <StatusBadge
            tone={
              item.status === 'paid'
                ? 'success'
                : item.status === 'overdue'
                  ? 'danger'
                  : 'neutral'
            }
          >
            {item.status === 'paid'
              ? 'Pagada'
              : item.status === 'overdue'
                ? 'Vencida'
                : 'Pendiente'}
          </StatusBadge>{' '}
          {text(item.creditor)}
        </p>
        <p className="home-figure">
          <small>Capital pendiente</small>
          <strong>
            <Amount value={cents(item.remaining)} currency={currency} />
          </strong>
          <small>
            de <Amount value={cents(item.principal)} currency={currency} />
          </small>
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
        {smallDate(item.day)} · {slot(item.slot, item.slot_label)} ·{' '}
        {String(item.servings)} raciones
        {recipe ? ` · ${recordName(recipe)}` : ''}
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
  if (group === 'bills') {
    const payment = item.payment as {
      id: string;
      method: string;
      account: string | null;
      amount: string;
    } | null;
    const status = billStatus(item);
    const days =
      (Date.parse(smallDate(item.due)) - Date.parse(today())) / 86400000;
    return (
      <div>
        <p>
          <StatusBadge tone={billStatusTones[status]}>
            {billStatusLabels[status]}
          </StatusBadge>{' '}
          Vence el {smallDate(item.due)}
        </p>
        {Boolean(item.provider) && <p>{String(item.provider)}</p>}
        <p>
          {item.amount ? (
            <>
              Facturado: <Amount value={value} currency={currency} />
            </>
          ) : billAmountState(item) === 'forecast' ? (
            'Prevista · importe por confirmar'
          ) : (
            'Importe por confirmar'
          )}
        </p>
        {!!item.expected_amount && (
          <p>
            {item.amount_type === 'fixed' ? 'Habitual' : 'Estimado'}:{' '}
            <Amount value={cents(item.expected_amount)} currency={currency} />
          </p>
        )}
        {!!item.period && <p>Periodo facturado: {String(item.period)}</p>}
        {!!item.issued && <p>Emisión: {String(item.issued)}</p>}
        {!!item.received && <p>Recibida el {String(item.received)}</p>}
        {!!item.paid && (
          <p>
            Pagada el {String(item.paid)}{' '}
            {payment && (
              <>
                · <Amount value={cents(payment.amount)} currency={currency} /> ·{' '}
                {payment.method} {payment.account} ·{' '}
                <span>Movimiento {payment.id.slice(0, 8)}</span>
              </>
            )}
          </p>
        )}
        {!item.cancelled &&
          !item.paid &&
          item.reminder_days != null &&
          days >= 0 &&
          days <= Number(item.reminder_days) && (
            <p role="status">
              {days === 0 ? 'Vence hoy' : `Vence en ${days} días`}
            </p>
          )}
        {!!item.notes && <p>{String(item.notes)}</p>}
      </div>
    );
  }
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
          <p>
            <StatusBadge
              tone={
                used >= value
                  ? 'danger'
                  : used * 100n >= value * 80n
                    ? 'warning'
                    : 'success'
              }
            >
              {used > value
                ? 'Presupuesto superado'
                : used === value
                  ? 'Presupuesto agotado'
                  : used * 100n >= value * 80n
                    ? 'Cerca del límite'
                    : 'Dentro del presupuesto'}
            </StatusBadge>
          </p>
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
