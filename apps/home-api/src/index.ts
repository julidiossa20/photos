import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  type ApplicationId,
  type FormIssue,
  formIssues,
  recipeImageSchema,
  shoppingUnits,
} from '@photos/shared';
import { Router } from 'express';
import type { DataSource, EntityManager } from 'typeorm';
import { z } from 'zod';
import {
  accountFor,
  applyMoneyContext,
  balanceSql,
  countryCode,
  currencyCode,
  financeRecords,
  financeRoutes,
  householdBalances,
  moneyContext,
  remainingSql,
} from './finance.js';

const uuid = z.uuid();
const title = z.string().trim().min(1).max(160);
const notes = z.string().trim().max(8000).default('');
const word = z.string().trim().max(160).default('');
const day = z.iso.date();
const dateOrNone = day.nullable().default(null);
const link = uuid.nullable().optional();
const parent = uuid.nullable().default(null);
const count = z.number().int().min(1).max(1000);
const amount = z.string().regex(/^[1-9]\d{0,14}$/);
const quantity = z.string().regex(/^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/);
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-01$/);
const ingredient = z.strictObject({
  name: title,
  quantity: quantity.nullable().default(null),
  unit: word,
  category: word,
});
const screens = {
  recipes: z.strictObject({
    name: title,
    description: notes,
    servings: count,
    minutes: z.number().int().min(0).max(1440).nullable().default(null),
    category: word,
    tags: z.array(title).max(20).default([]),
    steps: notes,
    notes,
    ingredients: z.array(ingredient).max(100).default([]),
    picture_id: link,
    image: recipeImageSchema.nullable().optional(),
    favorite: z.boolean().default(false),
  }),
  meals: z.strictObject({
    title,
    day,
    slot: z.enum(['breakfast', 'lunch', 'dinner', 'other']),
    recipe_id: parent,
    servings: count,
    notes,
    favorite: z.boolean().default(false),
  }),
  shopping_lists: z.strictObject({ name: title }),
  shopping_items: z.strictObject({
    list_id: uuid,
    name: title,
    quantity: quantity.nullable().default(null),
    unit: word,
    category: word,
    bought: z.boolean().default(false),
  }),
  categories: z.strictObject({ name: title }),
  movements: z.strictObject({
    ...moneyContext,
    account_id: link,
    kind: z.enum(['income', 'expense']),
    day,
    amount,
    category_id: parent,
    description: title,
    method: word,
    notes,
    document_id: link,
  }),
  bills: z.strictObject({
    ...moneyContext,
    name: title,
    category_id: parent,
    provider: word,
    amount,
    period: word,
    issued: dateOrNone,
    due: day,
    notes,
    document_id: link,
    recurrence: z
      .union([z.literal(1), z.literal(3), z.literal(12)])
      .nullable()
      .default(null),
  }),
  budgets: z.strictObject({
    month,
    category_id: uuid,
    amount,
    ...moneyContext,
  }),
  goals: z.strictObject({
    ...moneyContext,
    name: title,
    description: notes,
    target: amount,
    due: dateOrNone,
    status: z.enum(['active', 'complete', 'paused']),
    icon: z.enum(['favorite', 'calendar', 'folder', 'tag']).default('favorite'),
  }),
  contributions: z.strictObject({
    goal_id: uuid,
    amount,
    day,
    notes,
    kind: z.enum(['deposit', 'withdrawal']).default('deposit'),
  }),
  events: z.strictObject({ title, day, notes }),
  ...financeRecords,
  transfers: z.strictObject({}),
  debt_payments: z.strictObject({}),
} as const;
type Screen = keyof typeof screens;
const names = Object.keys(screens) as Screen[];
const collection = z.enum(names as [Screen, ...Screen[]]);
const views = {
  start: [
    'meals',
    'recipes',
    'bills',
    'shopping_items',
    'goals',
    'budgets',
    'events',
  ],
  meals: ['meals', 'recipes'],
  recipes: ['recipes'],
  shopping: ['shopping_lists', 'shopping_items'],
  money: ['movements', 'categories'],
  bills: ['bills', 'categories'],
  budgets: ['budgets', 'categories'],
  goals: ['goals', 'contributions'],
  calendar: ['meals', 'bills', 'goals', 'events', 'debts'],
  accounts: ['accounts', 'transfers'],
  debts: ['debts'],
  settings: [],
} satisfies Record<string, Screen[]>;
const contextGroups: Screen[] = [
  'movements',
  'bills',
  'budgets',
  'goals',
  'accounts',
  'debts',
];
const contextualFinance: Screen[] = [
  'movements',
  'bills',
  'budgets',
  'goals',
  'debts',
];

type Scope = {
  owner: string;
  actor: string;
  authenticated: string;
  role: string;
  applications: ApplicationId[];
};
type Options = {
  db: DataSource;
  scope(): Scope;
  error(
    status: number,
    code: string,
    message: string,
    issues?: FormIssue[],
  ): Error;
};
const windowStart = () => `${new Date().toISOString().slice(0, 7)}-01`;
const shiftDay = (date: string, days: number) => {
  const axis = new Date(`${date}T12:00:00Z`);
  axis.setUTCDate(axis.getUTCDate() + days);
  return axis.toISOString().slice(0, 10);
};
const shiftMonth = (month: string, count: number) => {
  const axis = new Date(`${month}T12:00:00Z`);
  axis.setUTCMonth(axis.getUTCMonth() + count);
  return `${axis.toISOString().slice(0, 7)}-01`;
};

export function homeRoutes({ db, scope, error }: Options) {
  const router = Router();
  const invalid = () =>
    error(400, 'INVALID_HOME_INPUT', 'Revisa los datos del formulario.');
  const missing = () =>
    error(404, 'HOME_NOT_FOUND', 'No encontramos ese elemento.');
  const conflict = (message: string) =>
    error(409, 'HOME_STATE_CHANGED', message);
  const parse = <T>(schema: z.ZodType<T>, input: unknown): T => {
    const checked = schema.safeParse(input);
    if (!checked.success)
      throw error(
        400,
        'INVALID_HOME_INPUT',
        'Revisa los datos del formulario.',
        formIssues(checked.error.issues),
      );
    return checked.data;
  };
  function screen(value: unknown): Screen {
    if (typeof value !== 'string' || !Object.hasOwn(screens, value))
      throw missing();
    return value as Screen;
  }
  async function log(
    manager: EntityManager,
    entity: string,
    id: string | null,
    operation: string,
  ) {
    const { owner, actor, authenticated } = scope();
    await manager.query(
      'INSERT INTO home.activity(owner_id,actor_id,effective_id,entity,resource_id,operation) VALUES($1,$2,$3,$4,$5,$6)',
      [owner, authenticated, actor, entity, id, operation],
    );
  }
  async function requireLink(
    manager: EntityManager,
    table: Screen,
    id: unknown,
  ) {
    if (typeof id !== 'string') return;
    if (
      !(
        await manager.query(
          `SELECT id FROM home.${table} WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL`,
          [scope().owner, id],
        )
      ).length
    )
      throw missing();
  }
  async function reference(
    manager: EntityManager,
    app: 'photos' | 'documents',
    id: unknown,
  ) {
    if (typeof id !== 'string') return;
    const table = app === 'photos' ? 'media' : 'documents';
    const extra =
      app === 'documents'
        ? "AND state='published' AND trashed_at IS NULL"
        : 'AND trashed_at IS NULL';
    if (
      !scope().applications.includes(app) ||
      !(
        await manager.query(
          `SELECT id FROM family_scope.${table} WHERE id=$1 ${extra}`,
          [id],
        )
      ).length
    )
      throw missing();
  }
  async function save(
    manager: EntityManager,
    group: Screen,
    id: string,
    change: Record<string, unknown>,
    creating: boolean,
  ) {
    const { owner, actor, authenticated } = scope();
    if (group === 'transfers' || group === 'debt_payments') throw missing();
    if (contextualFinance.includes(group)) {
      const [previous] = creating
        ? []
        : await manager.query(
            `SELECT currency,country FROM home.${group} WHERE owner_id=$1 AND id=$2`,
            [owner, id],
          );
      if (
        group === 'movements' &&
        creating &&
        !change.currency &&
        change.account_id
      ) {
        const account = await accountFor(
          manager,
          owner,
          change.account_id,
          undefined,
          error,
        );
        change.currency = account.currency;
        change.country ??= account.country;
      }
      await applyMoneyContext(manager, owner, change, previous);
      if (
        group === 'goals' &&
        previous &&
        (previous.currency !== change.currency ||
          previous.country !== change.country) &&
        (
          await manager.query(
            'SELECT 1 FROM home.contributions WHERE owner_id=$1 AND goal_id=$2 LIMIT 1',
            [owner, id],
          )
        ).length
      )
        throw conflict(
          'La meta conserva su país y moneda después de registrar aportaciones.',
        );
    }
    if (!creating && group === 'accounts') {
      const [previous] = await manager.query(
        'SELECT currency,country,opening_balance FROM home.accounts WHERE owner_id=$1 AND id=$2',
        [owner, id],
      );
      if (
        previous &&
        (previous.currency !== change.currency ||
          previous.country !== change.country ||
          previous.opening_balance !== change.opening_balance) &&
        (
          await manager.query(
            `SELECT 1 FROM home.movements WHERE owner_id=$1 AND account_id=$2
          UNION ALL SELECT 1 FROM home.transfers WHERE owner_id=$1 AND (source_id=$2 OR destination_id=$2) LIMIT 1`,
            [owner, id],
          )
        ).length
      )
        throw conflict(
          'La cuenta ya tiene actividad. Conserva su país, moneda y saldo inicial.',
        );
    }
    if (!creating && group === 'debts') {
      const [previous] = await manager.query(
        'SELECT currency,country,principal FROM home.debts WHERE owner_id=$1 AND id=$2',
        [owner, id],
      );
      if (
        previous &&
        (previous.currency !== change.currency ||
          previous.country !== change.country ||
          previous.principal !== change.principal) &&
        (
          await manager.query(
            'SELECT 1 FROM home.debt_payments WHERE owner_id=$1 AND debt_id=$2 LIMIT 1',
            [owner, id],
          )
        ).length
      )
        throw conflict(
          'La deuda ya tiene pagos. Conserva su país, moneda y capital inicial.',
        );
    }
    if (group === 'movements')
      await accountFor(
        manager,
        owner,
        change.account_id,
        change.currency,
        error,
      );
    const recipeImage = group === 'recipes' ? change.image : undefined;
    if (group === 'recipes') {
      delete change.image;
      if (typeof recipeImage === 'string') {
        const bytes = Buffer.from(recipeImage, 'base64');
        if (bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) throw invalid();
        change.picture_id = null;
      }
      await reference(manager, 'photos', change.picture_id);
      change.ingredients = JSON.stringify(change.ingredients);
    }
    await reference(manager, 'documents', change.document_id);
    await requireLink(manager, 'categories', change.category_id);
    await requireLink(manager, 'recipes', change.recipe_id);
    await requireLink(manager, 'shopping_lists', change.list_id);
    await requireLink(manager, 'goals', change.goal_id);
    if (group === 'contributions') {
      const [old] = creating
        ? []
        : await manager.query(
            'SELECT goal_id FROM home.contributions WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL',
            [owner, id],
          );
      if (old && old.goal_id !== change.goal_id)
        throw conflict('Conserva la meta de esta operación.');
      const [balance] = await manager.query(
        `SELECT COALESCE(sum(CASE WHEN kind='withdrawal' THEN -amount ELSE amount END),0)::text AS total
        FROM home.contributions WHERE owner_id=$1 AND goal_id=$2 AND deleted_at IS NULL AND id<>$3`,
        [owner, change.goal_id, id],
      );
      if (
        BigInt(balance.total) +
          BigInt(String(change.amount)) *
            (change.kind === 'withdrawal' ? -1n : 1n) <
        0n
      )
        throw conflict('La operación dejaría el ahorro por debajo de cero.');
    }
    if ((group === 'bills' || group === 'movements') && !creating) {
      const [current] = await manager.query(
        `SELECT ${group === 'bills' ? 'paid IS NOT NULL AS locked' : '(bill_id IS NOT NULL OR debt_payment_id IS NOT NULL) AS locked'} FROM home.${group} WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL`,
        [owner, id],
      );
      if (current?.locked)
        throw conflict(
          'Este registro corresponde a un pago. Corrígelo desde el registro original.',
        );
    }
    if (group === 'bills') {
      if (creating) change.series_id = id;
      change.repeat_day = Number(String(change.due).slice(-2));
    }
    if (creating && (group === 'movements' || group === 'contributions')) {
      change.actor_id = authenticated;
      change.effective_id = actor;
    }
    const fields = Object.entries(change);
    const keys = fields.map(([column]) => column);
    const values = fields.map(([, value]) => value);
    const parameters = keys.map((_, index) => `$${index + 3}`);
    const statement = creating
      ? `INSERT INTO home.${group}(owner_id,id,${keys.join(',')}) VALUES ($1,$2,${parameters.join(',')}) ON CONFLICT DO NOTHING RETURNING id`
      : `UPDATE home.${group} SET ${keys.map((key, index) => `${key}=${parameters[index]}`).join(',')}
          WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL RETURNING id`;
    const [stored] = await manager.query(
      `WITH stored AS (${statement}) SELECT id FROM stored`,
      [owner, id, ...values],
    );
    if (!stored) {
      if (creating) throw conflict('Ya existe un registro equivalente.');
      throw missing();
    }
    if (recipeImage !== undefined)
      await manager.query(
        `INSERT INTO home.recipe_images(owner_id,recipe_id,image) VALUES($1,$2,$3)
          ON CONFLICT(owner_id,recipe_id) DO UPDATE SET image=excluded.image`,
        [owner, id, recipeImage],
      );
    await log(manager, group, id, creating ? 'created' : 'updated');
  }

  router.use((_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  financeRoutes(router, { db, scope, error, log });
  router.get('/', async (req, res) => {
    const selected = parse(
      z.strictObject({
        month: month.default(windowStart),
        q: z.string().trim().max(120).optional(),
        view: z
          .enum(
            Object.keys(views) as [
              keyof typeof views,
              ...(keyof typeof views)[],
            ],
          )
          .default('start'),
        group: collection.optional(),
        offset: z.coerce.number().int().min(0).max(10000000).default(0),
        list: uuid.optional(),
        kind: z.enum(['income', 'expense']).optional(),
        category: uuid.optional(),
        billState: z.enum(['pending', 'overdue', 'paid', 'all']).optional(),
        today: day.optional(),
        from: day.optional(),
        to: day.optional(),
        lookup: z.string().trim().max(120).optional(),
        country: countryCode.optional(),
        currency: currencyCode.optional(),
        debt: uuid.optional(),
      }),
      req.query,
    );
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
                ? { from: selected.from, to: shiftDay(selected.to, 1) }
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
                "day,CASE slot WHEN 'breakfast' THEN 0 WHEN 'lunch' THEN 1 WHEN 'dinner' THEN 2 ELSE 3 END,title,id",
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
          if (state === 'paid') filters.push('item.paid IS NOT NULL');
          else if (state !== 'all') filters.push('item.paid IS NULL');
          if (state === 'overdue')
            filters.push(
              `item.due<${bind(selected.today ?? new Date().toISOString().slice(0, 10))}::date`,
            );
          if (selected.view === 'bills')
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
        const result: { item: unknown }[] = await manager.query(
          `SELECT ${object} AS item FROM home.${group} item
          WHERE owner_id=$1 ${group === 'debt_payments' || group === 'transfers' ? '' : 'AND deleted_at IS NULL'} ${clause} ${matching}
          ${filters.map((condition) => `AND ${condition}`).join(' ')} ORDER BY ${order} LIMIT 61 OFFSET ${bounded}`,
          parameters,
        );
        rows[group] = result.slice(0, 60).map(({ item }) => item);
        if (result.length > 60) nextOffsets[group] = offset + 60;
      }
      const financeParams = [
        owner,
        selected.month,
        selected.country ?? null,
        selected.currency ?? null,
      ];
      const dashboard = !selected.group && selected.view === 'start';
      const financial =
        !selected.group &&
        ['start', 'money', 'budgets'].includes(selected.view);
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
          (SELECT count(*)::int FROM home.bills WHERE owner_id=$1 AND paid IS NULL AND deleted_at IS NULL) AS pending,
          (SELECT count(*)::int FROM home.bills WHERE owner_id=$1 AND paid IS NULL AND deleted_at IS NULL AND due<$2::date) AS overdue,
          (SELECT count(*)::int FROM home.bills WHERE owner_id=$1 AND paid IS NULL AND deleted_at IS NULL AND due BETWEEN $2::date AND $2::date+7) AS upcoming,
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
        data: rows,
        nextOffsets,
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
                  row.country !== null &&
                  row.month === selected.month.slice(0, 7),
              ),
              availableByCountry: available.filter(
                (row) => row.country !== null,
              ),
              balancesByCountry: balances.filter((row) => row.country !== null),
            }
          : {}),
        currency: settings?.currency ?? 'COP',
      };
    });
    res.json(data);
  });

  router.get('/recipes/:id/image', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const [image] = await db.query(
      `SELECT image.image FROM home.recipe_images image JOIN home.recipes recipe
        ON recipe.owner_id=image.owner_id AND recipe.id=image.recipe_id
        WHERE image.owner_id=$1 AND image.recipe_id=$2 AND recipe.deleted_at IS NULL AND image.image IS NOT NULL`,
      [scope().owner, id],
    );
    if (!image) throw missing();
    res.type('image/jpeg').send(Buffer.from(image.image, 'base64'));
  });

  router.patch('/settings', async (req, res) => {
    const { currency } = parse(
      z.strictObject({
        currency: currencyCode,
      }),
      req.body,
    );
    await db.transaction(async (manager) => {
      if (scope().role !== 'administrator')
        throw error(
          403,
          'FORBIDDEN',
          'El administrador configura la moneda del hogar.',
        );
      const { owner } = scope();
      await manager.query(
        `INSERT INTO home.settings(owner_id,currency) VALUES($1,$2) ON CONFLICT(owner_id)
        DO UPDATE SET currency=excluded.currency`,
        [owner, currency],
      );
      await log(manager, 'settings', null, 'currency');
    });
    res.sendStatus(204);
  });

  router.get('/ledger.csv', async (req, res) => {
    const {
      month: period,
      country,
      currency,
    } = parse(
      z.strictObject({
        month: month.default(windowStart),
        country: countryCode.optional(),
        currency: currencyCode.optional(),
      }),
      req.query,
    );
    const quote = (value: string) =>
      `"${value.replace(/^(?=\s*[=+@-]|[\t\r])/, "'").replaceAll('"', '""')}"`;
    const owner = scope().owner;
    async function* lines() {
      let after: string | null = null;
      let cursor: string | null = null;
      while (!res.destroyed) {
        const rows: {
          id: string;
          day: string;
          kind: string;
          amount: string;
          description: string;
          method: string;
          category: string | null;
          currency: string;
          country: string;
          account: string | null;
          principal: string;
          interest: string;
          rate: string | null;
          rate_day: string | null;
          fee: string;
        }[] = await db.query(
          `WITH entries AS (
          SELECT item.id::text, item.day,
            CASE WHEN item.debt_payment_id IS NOT NULL THEN 'Pago de deuda'
              WHEN item.kind='income' THEN 'Ingreso' ELSE 'Gasto' END AS kind,
            amount::text,description,method,category.name AS category,item.currency,item.country,
            account.name AS account,debt_principal::text AS principal,COALESCE(payment.interest,0)::text AS interest,
            NULL::text AS rate,NULL::text AS rate_day,COALESCE(payment.fee,0)::text AS fee
          FROM home.movements item LEFT JOIN home.categories category ON item.category_id=category.id AND category.owner_id=item.owner_id
          LEFT JOIN home.accounts account ON account.owner_id=item.owner_id AND account.id=item.account_id
          LEFT JOIN home.debt_payments payment ON payment.owner_id=item.owner_id AND payment.id=item.debt_payment_id
          WHERE item.owner_id=$1 AND item.deleted_at IS NULL
          UNION ALL
          SELECT item.id::text||leg.side,item.day,leg.label,leg.amount::text,item.notes,'',NULL,account.currency,account.country,
            account.name,'0','0',trim_scale(item.rate)::text,to_char(item.rate_day,'YYYY-MM-DD'),leg.fee::text
          FROM home.transfers item CROSS JOIN LATERAL
            (VALUES ('-o','Transferencia enviada',item.source_id,item.source_amount,item.fee),
                    ('-d','Transferencia recibida',item.destination_id,item.destination_amount,0::bigint)) leg(side,label,account_id,amount,fee)
          JOIN home.accounts account ON account.owner_id=item.owner_id AND account.id=leg.account_id
          WHERE item.owner_id=$1 AND item.deleted_at IS NULL
          ) SELECT id,to_char(day,'YYYY-MM-DD') AS day,kind,amount,description,method,category,currency,country,account,principal,interest,rate,rate_day,fee
          FROM entries WHERE day>=$2::date AND day<$2::date+interval '1 month'
            AND ($3::date IS NULL OR (day,id)>($3::date,$4::text))
            AND ($5::text IS NULL OR country=$5) AND ($6::text IS NULL OR currency=$6)
            ORDER BY entries.day,id LIMIT 500`,
          [owner, period, after, cursor, country ?? null, currency ?? null],
        );
        if (after === null)
          yield 'Fecha,Tipo,Importe,Descripción,Método,Categoría,Moneda,País,Cuenta,Capital,Interés,Tasa,Fecha de tasa,Comisión\r\n';
        for (const row of rows) {
          yield `${[
            row.day,
            row.kind,
            row.amount.padStart(3, '0').replace(/(..)$/, '.$1'),
            row.description,
            row.method,
            row.category ?? '',
            row.currency,
            row.country,
            row.account ?? '',
            row.principal.padStart(3, '0').replace(/(..)$/, '.$1'),
            row.interest.padStart(3, '0').replace(/(..)$/, '.$1'),
            row.rate ?? '',
            row.rate_day ?? '',
            row.fee.padStart(3, '0').replace(/(..)$/, '.$1'),
          ]
            .map(quote)
            .join(',')}\r\n`;
          after = row.day;
          cursor = row.id;
        }
        if (rows.length < 500) return;
      }
    }
    res.attachment(`movimientos-${period.slice(0, 7)}.csv`).type('text/csv');
    await pipeline(Readable.from(lines()), res);
  });

  router.post('/bills/:id/pay', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const payment = parse(
      z.strictObject({ day, method: word, account_id: link }),
      req.body,
    );
    await db.transaction(async (manager) => {
      const { owner, actor, authenticated } = scope();
      const [bill] = await manager.query(
        'SELECT * FROM home.bills WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL FOR UPDATE',
        [owner, id],
      );
      if (!bill) throw missing();
      if (bill.paid)
        throw conflict(
          'La factura ya consta pagada. Usa Corregir pago para revertirla.',
        );
      await accountFor(
        manager,
        owner,
        payment.account_id,
        bill.currency,
        error,
      );
      await manager.query(
        `INSERT INTO home.movements(id,owner_id,kind,day,amount,category_id,description,method,notes,document_id,bill_id,actor_id,effective_id,currency,country,account_id)
          VALUES($1,$2,'expense',$3,$4,$5,$6,$7,'',$8,$9,$10,$11,$12,$13,$14)`,
        [
          randomUUID(),
          owner,
          payment.day,
          bill.amount,
          bill.category_id,
          bill.name,
          payment.method,
          bill.document_id,
          id,
          authenticated,
          actor,
          bill.currency,
          bill.country,
          payment.account_id ?? null,
        ],
      );
      await manager.query(
        'UPDATE home.bills SET paid=$3 WHERE owner_id=$1 AND id=$2',
        [owner, id, payment.day],
      );
      if (bill.recurrence)
        await manager.query(
          `INSERT INTO home.bills(id,owner_id,series_id,name,category_id,provider,amount,period,due,notes,recurrence,repeat_day,generated_from,currency,country)
        SELECT $3,owner_id,series_id,name,category_id,provider,amount,to_char(next.month,'YYYY-MM'),
          next.month::date+least(repeat_day,extract(day from next.month+interval '1 month - 1 day')::int)-1,notes,recurrence,repeat_day,id,currency,country
        FROM home.bills CROSS JOIN LATERAL
          (SELECT date_trunc('month',due)+make_interval(months=>recurrence) AS month) next
        WHERE owner_id=$1 AND id=$2 ON CONFLICT(owner_id,series_id,due)
        DO UPDATE SET deleted_at=NULL WHERE bills.generated_from=$2 AND bills.deleted_at IS NOT NULL AND bills.paid IS NULL`,
          [owner, id, randomUUID()],
        );
      await log(manager, 'bills', id, 'paid');
    });
    res.sendStatus(204);
  });

  router.post('/bills/:id/reverse', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const { keepNext } = parse(
      z.strictObject({ keepNext: z.boolean() }),
      req.body,
    );
    const result = await db.transaction(async (manager) => {
      const { owner } = scope();
      const [bill] = await manager.query(
        'SELECT paid FROM home.bills WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL FOR UPDATE',
        [owner, id],
      );
      if (!bill) throw missing();
      if (!bill.paid) return { next: 'unchanged' };
      const successors: { id: string; used: boolean }[] = await manager.query(
        `SELECT next.id,(next.paid IS NOT NULL OR EXISTS(
        SELECT 1 FROM home.activity WHERE owner_id=$1 AND entity='bills' AND resource_id=next.id AND operation NOT IN ('paid_reversed','recurrence_withdrawn')
      )) AS used FROM home.bills next WHERE next.owner_id=$1 AND next.generated_from=$2 AND next.deleted_at IS NULL FOR UPDATE`,
        [owner, id],
      );
      if (successors.some((next) => next.used) && !keepNext)
        throw conflict(
          'La siguiente factura ya fue utilizada. Confirma la reversión conservando ese vencimiento.',
        );
      const [movement] = await manager.query(
        `WITH changed AS (UPDATE home.movements SET deleted_at=now()
        WHERE owner_id=$1 AND bill_id=$2 AND deleted_at IS NULL RETURNING id) SELECT id FROM changed`,
        [owner, id],
      );
      if (!movement)
        throw conflict(
          'Falta el movimiento activo del pago. Revisa el historial antes de corregirlo.',
        );
      await log(manager, 'movements', movement.id, 'payment_voided');
      await manager.query(
        'UPDATE home.bills SET paid=NULL WHERE owner_id=$1 AND id=$2',
        [owner, id],
      );
      if (!keepNext)
        for (const next of successors) {
          await manager.query(
            'UPDATE home.bills SET deleted_at=now() WHERE owner_id=$1 AND id=$2',
            [owner, next.id],
          );
          await log(manager, 'bills', next.id, 'recurrence_withdrawn');
        }
      await log(manager, 'bills', id, 'paid_reversed');
      return {
        next: successors.length
          ? keepNext
            ? 'kept'
            : 'withdrawn'
          : 'unchanged',
      };
    });
    res.json(result);
  });

  router.post('/meals/copy', async (req, res) => {
    const copy = parse(
      z.strictObject({ start: day, end: day, destination: day }),
      req.body,
    );
    await db.transaction(async (manager) => {
      const { owner } = scope();
      const [range] = await manager.query(
        'SELECT $2::date-$1::date AS length',
        [copy.start, copy.end],
      );
      if (range.length < 0 || range.length > 31) throw invalid();
      await manager.query(
        `INSERT INTO home.meals(id,owner_id,title,day,slot,recipe_id,servings,notes,favorite)
        SELECT gen_random_uuid(),owner_id,title,$4::date+(day-$2::date),slot,recipe_id,servings,notes,favorite
        FROM home.meals item WHERE item.owner_id=$1 AND deleted_at IS NULL AND day BETWEEN $2 AND $3
        AND NOT EXISTS (SELECT 1 FROM home.meals match WHERE match.owner_id=item.owner_id AND match.deleted_at IS NULL
          AND match.day=$4::date+(item.day-$2::date) AND (match.slot,match.title)=(item.slot,item.title))`,
        [owner, copy.start, copy.end, copy.destination],
      );
      await log(manager, 'meals', null, 'copied');
    });
    res.sendStatus(204);
  });

  router.post('/shopping_lists/:id/from-meals', async (req, res) => {
    const list = parse(uuid, req.params.id);
    const range = parse(z.strictObject({ start: day, end: day }), req.body);
    await db.transaction(async (manager) => {
      const { owner } = scope();
      await requireLink(manager, 'shopping_lists', list);
      const [period] = await manager.query(
        'SELECT $2::date-$1::date AS length',
        [range.start, range.end],
      );
      if (period.length < 0 || period.length > 31) throw invalid();
      await manager.query(
        `WITH units AS (SELECT * FROM jsonb_to_recordset($5::jsonb) AS unit(source text, unit text, factor numeric)),
      ingredients AS (
        SELECT min(value->>'name') AS name,COALESCE(normalized.unit,value->>'unit') AS unit,value->>'category' AS category,
          CASE WHEN bool_and(value->>'quantity' IS NOT NULL)
            THEN sum((value->>'quantity')::numeric*COALESCE(normalized.factor,1)*meal.servings/recipe.servings)::numeric(16,3) END AS quantity
        FROM home.meals meal JOIN home.recipes recipe ON recipe.owner_id=meal.owner_id AND recipe.id=meal.recipe_id
        CROSS JOIN LATERAL jsonb_array_elements(recipe.ingredients) value
        LEFT JOIN units normalized ON normalized.source=lower(trim(value->>'unit'))
        WHERE meal.owner_id=$1 AND meal.deleted_at IS NULL AND recipe.deleted_at IS NULL AND meal.day BETWEEN $3 AND $4
        GROUP BY lower(value->>'name'),COALESCE(normalized.unit,value->>'unit'), value->>'category'
      ), planned AS (
        SELECT *,jsonb_build_array(lower(name),unit,category)::text AS key FROM ingredients
      ), removed AS (
        UPDATE home.shopping_items item SET deleted_at=now()
        WHERE item.owner_id=$1 AND item.list_id=$2 AND item.deleted_at IS NULL AND NOT item.bought
          AND item.generation_key IS NOT NULL AND NOT EXISTS(SELECT 1 FROM planned WHERE key=item.generation_key)
      ) INSERT INTO home.shopping_items(id,owner_id,list_id,name,quantity,unit,category,bought,generation_key)
        SELECT gen_random_uuid(),$1,$2,planned.name,planned.quantity,planned.unit,planned.category,false,planned.key
        FROM planned WHERE NOT EXISTS (
          SELECT 1 FROM home.shopping_items purchased
          LEFT JOIN units normalized ON normalized.source=lower(trim(purchased.unit))
          WHERE purchased.owner_id=$1 AND purchased.list_id=$2 AND purchased.deleted_at IS NULL
            AND purchased.bought AND purchased.generation_key IS NOT NULL AND purchased.generation_key<>planned.key
            AND lower(purchased.name)=lower(planned.name)
            AND COALESCE(normalized.unit,purchased.unit)=planned.unit AND purchased.category=planned.category
        )
      ON CONFLICT(owner_id,list_id,generation_key) WHERE generation_key IS NOT NULL AND deleted_at IS NULL
      DO UPDATE SET quantity=excluded.quantity,name=excluded.name,unit=excluded.unit,category=excluded.category`,
        [owner, list, range.start, range.end, JSON.stringify(shoppingUnits)],
      );
      await log(manager, 'shopping_lists', list, 'generated');
    });
    res.sendStatus(204);
  });

  router.post('/shopping_lists/:id/copy', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const copied = randomUUID();
    await db.transaction(async (manager) => {
      const { owner } = scope();
      await requireLink(manager, 'shopping_lists', id);
      await manager.query(
        `INSERT INTO home.shopping_lists(id,owner_id,name)
        SELECT $3,owner_id,left(name,150)||' (copia)' FROM home.shopping_lists WHERE owner_id=$1 AND id=$2`,
        [owner, id, copied],
      );
      await manager.query(
        `INSERT INTO home.shopping_items(id,owner_id,list_id,name,quantity,unit,category,bought)
        SELECT gen_random_uuid(),owner_id,$3,name,quantity,unit,category,false FROM home.shopping_items
        WHERE owner_id=$1 AND list_id=$2 AND deleted_at IS NULL`,
        [owner, id, copied],
      );
      await log(manager, 'shopping_lists', copied, 'copied');
    });
    res.status(201).json({ id: copied });
  });

  router.get('/history/:group/:id', async (req, res) => {
    const group = screen(req.params.group);
    const id = parse(uuid, req.params.id);
    const { offset } = parse(
      z.strictObject({
        offset: z.coerce.number().int().min(0).max(10000000).default(0),
      }),
      req.query,
    );
    const page = await db.query(
      `SELECT event.id::text,event.operation,event.created_at AS "createdAt",
      actor.name AS actor,effective.name AS effective
      FROM home.activity event LEFT JOIN public.users actor ON actor.id=event.actor_id
      LEFT JOIN public.users effective ON effective.id=event.effective_id
      WHERE event.owner_id=$1 AND event.entity=$2 AND event.resource_id=$3 ORDER BY event.id DESC LIMIT 101 OFFSET $4`,
      [scope().owner, group, id, offset],
    );
    res.json({
      items: page.slice(0, 100),
      nextOffset: page.length > 100 ? offset + 100 : null,
    });
  });

  router.post('/:group', async (req, res) => {
    const group = screen(req.params.group);
    const id = randomUUID();
    await db.transaction((manager) =>
      save(
        manager,
        group,
        id,
        parse(screens[group] as z.ZodType<Record<string, unknown>>, req.body),
        true,
      ),
    );
    res.status(201).json({ id });
  });

  router.patch('/:group/:id', async (req, res) => {
    const group = screen(req.params.group);
    const id = parse(uuid, req.params.id);
    await db.transaction((manager) =>
      save(
        manager,
        group,
        id,
        parse(screens[group] as z.ZodType<Record<string, unknown>>, req.body),
        false,
      ),
    );
    res.sendStatus(204);
  });

  router.delete('/:group/:id', async (req, res) => {
    const group = screen(req.params.group);
    const id = parse(uuid, req.params.id);
    await db.transaction(async (manager) => {
      if (group === 'debt_payments') throw missing();
      if (group === 'accounts') {
        const [used] = await manager.query(
          `SELECT EXISTS(SELECT 1 FROM home.movements WHERE owner_id=$1 AND account_id=$2 AND deleted_at IS NULL
          UNION ALL SELECT 1 FROM home.transfers WHERE owner_id=$1 AND (source_id=$2 OR destination_id=$2) AND deleted_at IS NULL) AS used`,
          [scope().owner, id],
        );
        if (used.used)
          throw conflict(
            'La cuenta tiene movimientos o transferencias activos.',
          );
      }
      if (
        group === 'debts' &&
        (
          await manager.query(
            'SELECT 1 FROM home.debt_payments WHERE owner_id=$1 AND debt_id=$2 AND deleted_at IS NULL LIMIT 1',
            [scope().owner, id],
          )
        ).length
      )
        throw conflict('Conserva las deudas con pagos registrados.');
      if (group === 'contributions') {
        const [balance] = await manager.query(
          `SELECT COALESCE(sum(CASE WHEN other.kind='withdrawal' THEN -other.amount ELSE other.amount END),0)::text AS total
          FROM home.contributions item LEFT JOIN home.contributions other ON other.owner_id=item.owner_id AND other.goal_id=item.goal_id
            AND other.id<>item.id AND other.deleted_at IS NULL WHERE item.owner_id=$1 AND item.id=$2`,
          [scope().owner, id],
        );
        if (BigInt(balance.total) < 0n)
          throw conflict(
            'Corrige primero los retiros que dependen de esta aportación.',
          );
      }
      const extra =
        group === 'movements'
          ? 'AND bill_id IS NULL AND debt_payment_id IS NULL'
          : group === 'bills'
            ? 'AND paid IS NULL'
            : '';
      const [changed] = await manager.query(
        `WITH updated AS (UPDATE home.${group} SET deleted_at=now() WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL ${extra}
          RETURNING id) SELECT id FROM updated`,
        [scope().owner, id],
      );
      if (!changed) throw missing();
      await log(manager, group, id, 'removed');
    });
    res.sendStatus(204);
  });
  return router;
}
