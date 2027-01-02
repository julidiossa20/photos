import type { Router } from 'express';
import { balanceSql, remainingSql } from './finance.js';
import { expandBills } from './schedules.js';

import { contextGroups, type Screen, views } from './schemas.js';
import {
  type HomeServices,
  shiftDay,
  shiftMonth,
  windowStart,
} from './service.js';
import { snapshotQuery } from './snapshotQuery.js';
import { readSnapshotReport } from './snapshotReport.js';
export function registerSnapshot(
  router: Router,
  { db, scope, parse }: HomeServices,
) {
  router.get('/', async (req, res) => {
    const selected = parse(snapshotQuery, req.query);
    if (['bills', 'start', 'calendar'].includes(selected.view))
      await db.transaction(async (manager) => {
        const { owner } = scope();
        await manager.query(
          'SELECT pg_advisory_xact_lock(hashtextextended($1,37))',
          [owner],
        );
        await expandBills(manager, owner);
      });
    const data = await db.transaction('REPEATABLE READ', async (manager) => {
      const { owner, applications } = scope();
      const documents = applications.includes('documents');
      const photos = applications.includes('photos');
      const [settings] = await manager.query(
        'SELECT currency FROM home.settings WHERE owner_id=$1',
        [owner],
      );
      const rows: Partial<Record<Screen, unknown[]>> = {};
      const nextOffsets: Partial<Record<Screen, number>> = {};
      const groups: Screen[] = selected.group
        ? [selected.group]
        : views[selected.view];
      for (const group of groups) {
        const parameters: unknown[] = [owner];
        const bind = (value: unknown) => `$${parameters.push(value)}`;
        const columns =
          group === 'movements' || group === 'bills' || group === 'debts'
            ? `to_jsonb(item) - 'document_id' || jsonb_build_object('document_id',CASE WHEN ${bind(documents)}::boolean AND EXISTS (SELECT 1 FROM family_scope.documents doc WHERE doc.id=item.document_id AND doc.state='published' AND doc.trashed_at IS NULL) THEN item.document_id END)`
            : group === 'recipes'
              ? `to_jsonb(item) - 'picture_id' || jsonb_build_object(
                'picture_id',CASE WHEN ${bind(photos)}::boolean AND EXISTS (SELECT 1 FROM family_scope.media photo WHERE photo.id=item.picture_id AND photo.trashed_at IS NULL) THEN item.picture_id END,
                'has_image', EXISTS (SELECT 1 FROM home.recipe_images image WHERE image.owner_id=item.owner_id AND image.recipe_id=item.id AND image.image IS NOT NULL))`
              : 'to_jsonb(item)';
        const dated: Partial<Record<Screen, string>> = {
          meals: 'day',
          movements: 'day',
          budgets: 'month',
          events: 'day',
        };
        const field = dated[group];
        const calendar =
          selected.view === 'calendar' || selected.view === 'meals';
        const dateField =
          field ??
          (calendar && ['bills', 'goals', 'debts'].includes(group)
            ? 'due'
            : undefined);
        const moment = selected.today ?? shiftDay(windowStart(), 0);
        const explicit = Boolean(selected.from && selected.to);
        let clause = '';
        if (
          group === 'recipes' &&
          selected.view === 'start' &&
          !selected.group
        ) {
          clause = `AND EXISTS (
            SELECT 1 FROM home.meals meal
            WHERE meal.owner_id=item.owner_id AND meal.recipe_id=item.id
              AND meal.deleted_at IS NULL AND meal.day=${bind(moment)}::date
          )`;
        } else if (dateField === 'month') {
          const from = bind(selected.month);
          const to = bind(shiftMonth(selected.month, 1));
          clause = `AND item.month>=${from}::date AND item.month<${to}::date`;
        } else if (dateField) {
          // Weeks may cross month boundaries, so explicit ranges win over the
          // selected month and the dashboard always anchors on today.
          const bounds =
            selected.view === 'start' &&
            (group === 'meals' || group === 'events')
              ? { from: moment, to: shiftDay(moment, 35) }
              : selected.from && selected.to
                ? {
                    from: selected.from,
                    // Meal windows hold at most 62 days so one page covers a month.
                    to:
                      group === 'meals' &&
                      shiftDay(selected.to, 1) > shiftDay(selected.from, 62)
                        ? shiftDay(selected.from, 62)
                        : shiftDay(selected.to, 1),
                  }
                : calendar
                  ? {
                      from: shiftDay(selected.month, -6),
                      to: shiftDay(shiftMonth(selected.month, 1), 6),
                    }
                  : {
                      from: selected.month,
                      to: shiftMonth(selected.month, 1),
                    };
          const from = bind(bounds.from);
          const to = bind(bounds.to);
          clause = `AND item.${dateField}>=${from}::date AND item.${dateField}<${to}::date`;
        }
        const order =
          (
            {
              meals:
                "day,CASE slot WHEN 'breakfast' THEN 0 WHEN 'midmorning' THEN 1 WHEN 'lunch' THEN 2 WHEN 'snack' THEN 3 WHEN 'dinner' THEN 4 WHEN 'late_snack' THEN 5 ELSE 6 END,title,id",
              movements: 'day DESC,id',
              bills: 'due,id',
              events: 'day,title,id',
              recipes: 'lower(name),id',
              shopping_items: 'bought,lower(category),lower(name),id',
              contributions: 'day DESC,id',
              transfers: 'day DESC,id',
              debt_payments: 'day DESC,id',
              debts: 'due NULLS LAST,id',
            } as Partial<Record<Screen, string>>
          )[group] ?? 'id';
        const attribution = [
          'movements',
          'contributions',
          'transfers',
          'debt_payments',
        ].includes(group)
          ? " || jsonb_build_object('actor_name',(SELECT name FROM public.users WHERE id=item.actor_id),'effective_name',(SELECT name FROM public.users WHERE id=item.effective_id))"
          : '';
        const object =
          columns.replace(
            'to_jsonb(item)',
            "to_jsonb(item) - 'owner_id' - 'deleted_at'",
          ) +
          (group === 'movements' ||
          group === 'bills' ||
          group === 'budgets' ||
          group === 'contributions'
            ? " || jsonb_build_object('amount',item.amount::text)"
            : group === 'goals'
              ? " || jsonb_build_object('target',item.target::text)"
              : '') +
          attribution +
          ((
            {
              bills: ` || jsonb_build_object('expected_amount', item.expected_amount::text,
              'schedule',(SELECT root.schedule FROM home.bills root WHERE root.id=item.series_id AND root.owner_id=item.owner_id),
              'payment',(SELECT jsonb_build_object('id',m.id,'day',m.day,'amount',m.amount::text,'method',m.method,'account_id',m.account_id,'account',a.name) FROM home.movements m LEFT JOIN home.accounts a ON a.id=m.account_id AND a.owner_id=m.owner_id WHERE m.owner_id=item.owner_id AND m.bill_id=item.id AND m.deleted_at IS NULL))`,
              movements:
                " || jsonb_build_object('debt_principal', item.debt_principal::text)",
              accounts: ` || jsonb_build_object('opening_balance', item.opening_balance::text, 'balance', (${balanceSql})::text)`,
              debts: ` || jsonb_build_object('principal', item.principal::text, 'installment', item.installment::text, 'remaining', (${remainingSql})::text,
               'status', CASE WHEN (${remainingSql})=0 THEN 'paid' WHEN item.due<current_date THEN 'overdue' ELSE 'open' END)`,
              transfers: ` || jsonb_build_object('source_amount',item.source_amount::text,'destination_amount',item.destination_amount::text,
              'fee',item.fee::text,'rate',trim_scale(item.rate)::text,'reversed',item.deleted_at IS NOT NULL,
              'source',(SELECT jsonb_build_object('name',name,'currency',currency,'country',country) FROM home.accounts WHERE owner_id=item.owner_id AND id=item.source_id),
              'destination',(SELECT jsonb_build_object('name',name,'currency',currency,'country',country) FROM home.accounts WHERE owner_id=item.owner_id AND id=item.destination_id))`,
              debt_payments: ` || jsonb_build_object('principal',item.principal::text,'interest',item.interest::text,
              'fee',item.fee::text,'reversed',item.deleted_at IS NOT NULL,
              'currency',(SELECT currency FROM home.debts WHERE owner_id=item.owner_id AND id=item.debt_id))`,
            } as Partial<Record<Screen, string>>
          )[group] ?? '');
        let matching = '';
        if (group === 'movements') {
          const filter = bind(selected.q ?? null);
          matching = `AND (${filter}::text IS NULL OR strpos(lower(concat_ws(' ',description,method,notes)),lower(${filter}))>0)`;
        }
        const filters: string[] = [];
        if (
          group === 'bills' &&
          (selected.view !== 'bills' ||
            (selected.billState !== 'cancelled' &&
              selected.billState !== 'all'))
        )
          filters.push('NOT item.cancelled');
        if (contextGroups.includes(group)) {
          const dashboardBills =
            selected.view === 'start' && !selected.group && group === 'bills';
          if (selected.country && !dashboardBills)
            filters.push(`item.country=${bind(selected.country)}`);
          if (selected.currency && !dashboardBills)
            filters.push(`item.currency=${bind(selected.currency)}`);
        }
        if (group === 'transfers' && (selected.country || selected.currency)) {
          const conditions = [
            selected.country ? `account.country=${bind(selected.country)}` : '',
            selected.currency
              ? `account.currency=${bind(selected.currency)}`
              : '',
          ].filter(Boolean);
          filters.push(`EXISTS (SELECT 1 FROM home.accounts account WHERE account.owner_id=item.owner_id
            AND account.id IN (item.source_id,item.destination_id) AND ${conditions.join(' AND ')})`);
        }
        if (group === 'debt_payments')
          filters.push(`item.debt_id=${bind(selected.debt ?? null)}::uuid`);
        if (
          group === 'contributions' &&
          (selected.country || selected.currency)
        ) {
          const conditions = [
            selected.country ? `goal.country=${bind(selected.country)}` : '',
            selected.currency ? `goal.currency=${bind(selected.currency)}` : '',
          ].filter(Boolean);
          filters.push(`EXISTS (SELECT 1 FROM home.goals goal WHERE goal.owner_id=item.owner_id
            AND goal.id=item.goal_id AND ${conditions.join(' AND ')})`);
        }
        if (calendar && group === 'debts') filters.push(`(${remainingSql})>0`);
        if (group === 'debts' && selected.q)
          filters.push(
            `strpos(lower(concat_ws(' ',item.name,item.creditor,item.notes)), lower(${bind(selected.q)}))>0`,
          );
        if (group === 'shopping_items') {
          if (selected.view === 'start' && !selected.group)
            filters.push('NOT item.bought');
          if (selected.list)
            filters.push(`item.list_id=${bind(selected.list)}`);
          else if (selected.view === 'shopping')
            filters.push(
              'item.list_id=(SELECT id FROM home.shopping_lists WHERE owner_id=$1 AND deleted_at IS NULL ORDER BY id LIMIT 1)',
            );
          filters.push(
            'EXISTS (SELECT 1 FROM home.shopping_lists list WHERE list.id=item.list_id AND list.owner_id=$1 AND list.deleted_at IS NULL)',
          );
        }
        if (group === 'movements' && selected.kind)
          filters.push(`item.kind=${bind(selected.kind)}`);
        if (group === 'movements' && selected.category)
          filters.push(`item.category_id=${bind(selected.category)}`);
        if (
          group === 'bills' &&
          (selected.view === 'bills' || selected.view === 'start')
        ) {
          const state =
            selected.view === 'start'
              ? 'pending'
              : (selected.billState ?? 'pending');
          if (state === 'cancelled') filters.push('item.cancelled');
          if (state === 'scheduled')
            filters.push('item.received IS NULL AND item.amount IS NULL');
          if (state === 'received')
            filters.push(
              '(item.received IS NOT NULL OR item.amount IS NOT NULL)',
            );
          if (state === 'upcoming')
            filters.push(
              `item.due>=${bind(selected.today ?? new Date().toISOString().slice(0, 10))}::date`,
            );
          if (state === 'paid') filters.push('item.paid IS NOT NULL');
          else if (state !== 'all') filters.push('item.paid IS NULL');
          if (state === 'overdue')
            filters.push(
              `item.due<${bind(selected.today ?? new Date().toISOString().slice(0, 10))}::date`,
            );
          if (
            selected.view === 'bills' &&
            state !== 'overdue' &&
            state !== 'upcoming'
          )
            filters.push(
              `item.due>=${bind(selected.month)}::date AND item.due<${bind(selected.month)}::date+interval '1 month'`,
            );
        }
        if (group === 'recipes' && selected.q)
          filters.push(
            `strpos(lower(concat_ws(' ',item.name,item.category,array_to_string(item.tags,' '))),lower(${bind(selected.q)}))>0`,
          );
        if (
          selected.lookup &&
          [
            'categories',
            'recipes',
            'shopping_lists',
            'goals',
            'accounts',
          ].includes(group)
        )
          filters.push(
            `strpos(lower(item.name),lower(${bind(selected.lookup)}))>0`,
          );
        const offset = selected.group ? selected.offset : 0;
        const bounded = bind(offset);
        const size =
          group === 'meals' && explicit && selected.view !== 'start' ? 400 : 60;
        const result: { item: unknown }[] = await manager.query(
          `SELECT ${object} AS item FROM home.${group} item
          WHERE owner_id=$1 ${group === 'debt_payments' || group === 'transfers' ? '' : 'AND deleted_at IS NULL'} ${clause} ${matching}
          ${filters.map((condition) => `AND ${condition}`).join(' ')} ORDER BY ${order} LIMIT ${size + 1} OFFSET ${bounded}`,
          parameters,
        );
        rows[group] = result.slice(0, size).map(({ item }) => item);
        if (result.length > size) nextOffsets[group] = offset + size;
      }
      return {
        data: rows,
        nextOffsets,
        ...(await readSnapshotReport(manager, owner, selected)),
        currency: settings?.currency ?? 'COP',
      };
    });
    res.json(data);
  });
}
