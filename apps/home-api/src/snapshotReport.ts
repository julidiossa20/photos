import type { EntityManager } from 'typeorm';
import { householdBalances, remainingSql } from './finance.js';
import type { SnapshotQuery } from './snapshotQuery.js';
export async function readSnapshotReport(
  manager: EntityManager,
  owner: string,
  selected: SnapshotQuery,
) {
  const financeParams = [
    owner,
    selected.month,
    selected.country ?? null,
    selected.currency ?? null,
  ];
  const dashboard = !selected.group && selected.view === 'start';
  const financial =
    !selected.group && ['start', 'money', 'budgets'].includes(selected.view);
  const summary: {
    country: string | null;
    currency: string;
    month: string;
    income: string;
    expenses: string;
  }[] = financial
    ? await manager.query(
        `WITH periods AS (
          SELECT generate_series($2::date-interval '5 months',$2::date,interval '1 month')::date AS month
        ), currencies AS (
          SELECT country,currency FROM home.cashflow WHERE owner_id=$1
            AND ($3::text IS NULL OR country=$3) AND ($4::text IS NULL OR currency=$4)
          UNION
          SELECT country,currency FROM home.budgets WHERE owner_id=$1 AND deleted_at IS NULL
            AND ($3::text IS NULL OR country=$3) AND ($4::text IS NULL OR currency=$4)
        ) SELECT to_char(period.month,'YYYY-MM') AS month, currencies.country,currencies.currency,
          COALESCE(sum(item.amount) FILTER(WHERE kind='income'),0)::text AS income,
          COALESCE(sum(item.amount) FILTER(WHERE kind='expense'),0)::text AS expenses
        FROM periods period CROSS JOIN currencies LEFT JOIN home.cashflow item ON item.owner_id=$1
          AND item.currency=currencies.currency AND item.country=currencies.country
          AND item.day>=period.month AND item.day<period.month+interval '1 month'
        GROUP BY GROUPING SETS ((period.month,currencies.currency), (period.month,currencies.country,currencies.currency))
        ORDER BY period.month,currencies.country,currencies.currency`,
        financeParams,
      )
    : [];
  const categories = financial
    ? await manager.query(
        `SELECT item.category_id, item.currency, item.country, COALESCE(category.name,'Sin categoría') AS name, sum(item.amount)::text AS amount
        FROM home.cashflow item LEFT JOIN home.categories category ON item.category_id=category.id AND category.owner_id=item.owner_id
        WHERE item.owner_id=$1 AND item.kind='expense'
          AND ($3::text IS NULL OR item.country=$3) AND ($4::text IS NULL OR item.currency=$4)
          AND item.day>=$2::date AND item.day<$2::date+interval '1 month'
        GROUP BY item.category_id,item.currency,item.country,category.name ORDER BY item.currency,sum(item.amount) DESC`,
        financeParams,
      )
    : [];
  const goalTotals =
    !selected.group && ['start', 'goals'].includes(selected.view)
      ? await manager.query(
          `SELECT contribution.goal_id,sum(CASE WHEN contribution.kind='withdrawal' THEN -contribution.amount ELSE contribution.amount END)::text AS amount
                FROM home.contributions contribution JOIN home.goals goal ON goal.owner_id=contribution.owner_id AND goal.id=contribution.goal_id
                WHERE contribution.owner_id=$1 AND contribution.deleted_at IS NULL
                  AND ($2::text IS NULL OR goal.country=$2) AND ($3::text IS NULL OR goal.currency=$3)
                GROUP BY contribution.goal_id`,
          [owner, selected.country ?? null, selected.currency ?? null],
        )
      : [];
  const [attention] =
    !selected.group && selected.view === 'start'
      ? await manager.query(
          `SELECT
          (SELECT count(*)::int FROM home.bills WHERE owner_id=$1 AND NOT cancelled AND paid IS NULL AND deleted_at IS NULL) AS pending,
          (SELECT count(*)::int FROM home.bills WHERE owner_id=$1 AND NOT cancelled AND paid IS NULL AND deleted_at IS NULL AND due<$2::date) AS overdue,
          (SELECT count(*)::int FROM home.bills WHERE owner_id=$1 AND NOT cancelled AND paid IS NULL AND deleted_at IS NULL AND due BETWEEN $2::date AND $2::date+7) AS upcoming,
          (SELECT count(*)::int FROM home.debts item WHERE owner_id=$1 AND deleted_at IS NULL
            AND ($3::text IS NULL OR country=$3) AND ($4::text IS NULL OR currency=$4)
            AND (${remainingSql})>0) AS open_debts,
          (SELECT count(*)::int FROM home.shopping_items item JOIN home.shopping_lists list ON list.id=item.list_id AND list.deleted_at IS NULL
            WHERE item.owner_id=$1 AND NOT item.bought AND item.deleted_at IS NULL) AS shopping`,
          [
            owner,
            selected.today ?? new Date().toISOString().slice(0, 10),
            selected.country ?? null,
            selected.currency ?? null,
          ],
        )
      : [];
  const available: {
    country: string | null;
    currency: string;
    amount: string;
  }[] = financial
    ? await manager.query(
        `SELECT budget.country,budget.currency,sum(budget.amount-COALESCE((SELECT sum(item.amount) FROM home.cashflow item
          WHERE item.owner_id=$1 AND item.category_id=budget.category_id AND item.currency=budget.currency
            AND item.country=budget.country AND item.kind='expense' AND item.day>=$2::date AND item.day<$2::date+interval '1 month'),0))::text AS amount
          FROM home.budgets budget WHERE owner_id=$1 AND month=$2::date AND deleted_at IS NULL
            AND ($3::text IS NULL OR country=$3) AND ($4::text IS NULL OR currency=$4)
          GROUP BY GROUPING SETS ((budget.currency), (budget.country,budget.currency))`,
        financeParams,
      )
    : [];
  const balances = dashboard
    ? await householdBalances(manager, [
        owner,
        selected.month,
        selected.country ?? null,
        selected.currency ?? null,
      ])
    : [];
  return {
    attention,
    summary: summary.flatMap(({ country, ...row }) =>
      country === null ? [row] : [],
    ),
    byCategory: categories,
    goalTotals,
    available: available.flatMap(({ country, ...row }) =>
      country === null ? [row] : [],
    ),
    balances: balances.flatMap(({ country, ...row }) =>
      country === null ? [row] : [],
    ),
    ...(dashboard
      ? {
          summaryByCountry: summary.filter(
            (row) =>
              row.country !== null && row.month === selected.month.slice(0, 7),
          ),
          availableByCountry: available.filter((row) => row.country !== null),
          balancesByCountry: balances.filter((row) => row.country !== null),
        }
      : {}),
  };
}
