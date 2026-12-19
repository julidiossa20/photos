import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ApplicationId } from '@photos/shared';
import { Router } from 'express';
import type { DataSource, EntityManager } from 'typeorm';
import { z } from 'zod';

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
  budgets: z.strictObject({ month, category_id: uuid, amount }),
  goals: z.strictObject({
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
} as const;
type Screen = keyof typeof screens;
const names = Object.keys(screens) as Screen[];
const collection = z.enum(names as [Screen, ...Screen[]]);
const views = {
  start: ['meals', 'bills', 'shopping_items', 'goals', 'budgets', 'events'],
  meals: ['meals', 'recipes'],
  recipes: ['recipes'],
  shopping: ['shopping_lists', 'shopping_items'],
  money: ['movements', 'categories'],
  bills: ['bills', 'categories'],
  budgets: ['budgets', 'categories'],
  goals: ['goals', 'contributions'],
  calendar: ['meals', 'bills', 'goals', 'events'],
  settings: [],
} satisfies Record<string, Screen[]>;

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
  error(status: number, code: string, message: string): Error;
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
    if (!checked.success) throw invalid();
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
    if (group === 'recipes') {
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
        `SELECT ${group === 'bills' ? 'paid AS locked' : 'bill_id AS locked'} FROM home.${group} WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL`,
        [owner, id],
      );
      if (current?.locked)
        throw conflict('Este registro está ligado a una factura pagada.');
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
    await log(manager, group, id, creating ? 'created' : 'updated');
  }

  router.use((_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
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
        const application = bind(group === 'recipes' ? photos : documents);
        const columns =
          group === 'movements' || group === 'bills'
            ? `to_jsonb(item) - 'document_id' || jsonb_build_object('document_id',CASE WHEN ${application} AND EXISTS (SELECT 1 FROM family_scope.documents doc WHERE doc.id=item.document_id AND doc.state='published' AND doc.trashed_at IS NULL) THEN item.document_id END)`
            : group === 'recipes'
              ? `to_jsonb(item) - 'picture_id' || jsonb_build_object('picture_id',CASE WHEN ${application} AND EXISTS (SELECT 1 FROM family_scope.media photo WHERE photo.id=item.picture_id AND photo.trashed_at IS NULL) THEN item.picture_id END)`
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
          (calendar && ['bills', 'goals'].includes(group) ? 'due' : undefined);
        const moment = selected.today ?? shiftDay(windowStart(), 0);
        let clause = '';
        if (dateField === 'month') {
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
              meals: 'day,slot,title,id',
              movements: 'day DESC,id',
              bills: 'due,id',
              events: 'day,title,id',
              recipes: 'lower(name),id',
              shopping_items: 'bought,lower(category),lower(name),id',
              contributions: 'day DESC,id',
            } as Partial<Record<Screen, string>>
          )[group] ?? 'id';
        const attribution =
          group === 'movements' || group === 'contributions'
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
          attribution;
        let matching = '';
        if (group === 'movements') {
          const filter = bind(selected.q ?? null);
          matching = `AND (${filter}::text IS NULL OR strpos(lower(concat_ws(' ',description,method,notes)),lower(${filter}))>0)`;
        }
        const filters: string[] = [];
        if (group === 'shopping_items') {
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
          ['categories', 'recipes', 'shopping_lists', 'goals'].includes(group)
        )
          filters.push(
            `strpos(lower(item.name),lower(${bind(selected.lookup)}))>0`,
          );
        const offset = selected.group ? selected.offset : 0;
        const bounded = bind(offset);
        const result: { item: unknown }[] = await manager.query(
          `SELECT ${object} AS item FROM home.${group} item
          WHERE owner_id=$1 AND deleted_at IS NULL ${clause} ${matching}
          ${filters.map((condition) => `AND ${condition}`).join(' ')} ORDER BY ${order} LIMIT 61 OFFSET ${bounded}`,
          parameters,
        );
        rows[group] = result.slice(0, 60).map(({ item }) => item);
        if (result.length > 60) nextOffsets[group] = offset + 60;
      }
      const financial =
        !selected.group &&
        ['start', 'money', 'budgets'].includes(selected.view);
      const summary = financial
        ? await manager.query(
            `WITH periods AS (
          SELECT generate_series($2::date-interval '5 months',$2::date,interval '1 month')::date AS month
        ) SELECT to_char(period.month,'YYYY-MM') AS month,
          COALESCE(sum(item.amount) FILTER(WHERE kind='income'),0)::text AS income,
          COALESCE(sum(item.amount) FILTER(WHERE kind='expense'),0)::text AS expenses
        FROM periods period LEFT JOIN home.movements item ON item.owner_id=$1 AND item.deleted_at IS NULL
          AND item.day>=period.month AND item.day<period.month+interval '1 month'
        GROUP BY period.month ORDER BY period.month`,
            [owner, selected.month],
          )
        : [];
      const categories = financial
        ? await manager.query(
            `SELECT item.category_id, COALESCE(category.name,'Sin categoría') AS name, sum(item.amount)::text AS amount
        FROM home.movements item LEFT JOIN home.categories category ON item.category_id=category.id AND category.owner_id=item.owner_id
        WHERE item.owner_id=$1 AND item.deleted_at IS NULL AND item.kind='expense'
          AND item.day>=$2::date AND item.day<$2::date+interval '1 month'
        GROUP BY item.category_id,category.name ORDER BY sum(item.amount) DESC`,
            [owner, selected.month],
          )
        : [];
      const goalTotals =
        !selected.group && ['start', 'goals'].includes(selected.view)
          ? await manager.query(
              "SELECT goal_id,sum(CASE WHEN kind='withdrawal' THEN -amount ELSE amount END)::text AS amount FROM home.contributions WHERE owner_id=$1 AND deleted_at IS NULL GROUP BY goal_id",
              [owner],
            )
          : [];
      const [attention] =
        !selected.group && selected.view === 'start'
          ? await manager.query(
              `SELECT
          (SELECT count(*)::int FROM home.bills WHERE owner_id=$1 AND paid IS NULL AND deleted_at IS NULL) AS pending,
          (SELECT count(*)::int FROM home.bills WHERE owner_id=$1 AND paid IS NULL AND deleted_at IS NULL AND due<$2::date) AS overdue,
          (SELECT count(*)::int FROM home.bills WHERE owner_id=$1 AND paid IS NULL AND deleted_at IS NULL AND due BETWEEN $2::date AND $2::date+7) AS upcoming,
          (SELECT count(*)::int FROM home.shopping_items item JOIN home.shopping_lists list ON list.id=item.list_id AND list.deleted_at IS NULL
            WHERE item.owner_id=$1 AND NOT item.bought AND item.deleted_at IS NULL) AS shopping,
          (SELECT sum(budget.amount-COALESCE((SELECT sum(item.amount) FROM home.movements item
            WHERE item.owner_id=$1 AND item.category_id=budget.category_id AND item.deleted_at IS NULL AND item.kind='expense'
              AND item.day>=$3::date AND item.day<$3::date+interval '1 month'),0))::text
           FROM home.budgets budget WHERE owner_id=$1 AND month=$3::date AND deleted_at IS NULL) AS available`,
              [
                owner,
                selected.today ?? new Date().toISOString().slice(0, 10),
                selected.month,
              ],
            )
          : [];
      return {
        data: rows,
        nextOffsets,
        attention,
        summary,
        byCategory: categories,
        goalTotals,
        currency: settings?.currency ?? 'COP',
      };
    });
    res.json(data);
  });

  router.patch('/settings', async (req, res) => {
    const { currency } = parse(
      z.strictObject({
        currency: z.enum([
          'COP',
          'EUR',
          'USD',
          'MXN',
          'ARS',
          'CLP',
          'PEN',
          'GBP',
        ]),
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
      const [previous] = await manager.query(
        'SELECT currency FROM home.settings WHERE owner_id=$1',
        [owner],
      );
      const [used] = await manager.query(
        `SELECT EXISTS(SELECT 1 FROM home.movements WHERE owner_id=$1
        UNION ALL SELECT 1 FROM home.bills WHERE owner_id=$1
        UNION ALL SELECT 1 FROM home.budgets WHERE owner_id=$1
        UNION ALL SELECT 1 FROM home.goals WHERE owner_id=$1) AS active`,
        [owner],
      );
      if (used.active && (previous?.currency ?? 'COP') !== currency)
        throw conflict('La moneda se configura antes de registrar importes.');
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
    const { month: period } = parse(
      z.strictObject({ month: month.default(windowStart) }),
      req.query,
    );
    const quote = (value: string) =>
      `"${value.replace(/^(?=\s*[=+@-]|[\t\r])/, "'").replaceAll('"', '""')}"`;
    const owner = scope().owner;
    async function* lines() {
      let after: string | null = null;
      let lastId: string | null = null;
      while (!res.destroyed) {
        const rows: {
          id: string;
          day: string;
          kind: string;
          amount: string;
          description: string;
          method: string;
          category: string | null;
        }[] = await db.query(
          `SELECT item.id,item.day::text,kind,amount::text,description,method,category.name AS category
          FROM home.movements item LEFT JOIN home.categories category ON item.category_id=category.id AND category.owner_id=item.owner_id
          WHERE item.owner_id=$1 AND item.deleted_at IS NULL AND item.day>=$2::date AND item.day<$2::date+interval '1 month'
            AND ($3::date IS NULL OR (item.day,item.id)>($3::date,$4::uuid)) ORDER BY item.day,item.id LIMIT 500`,
          [owner, period, after, lastId],
        );
        if (after === null)
          yield 'Fecha,Tipo,Importe,Descripción,Método,Categoría\r\n';
        for (const row of rows) {
          yield `${[
            row.day,
            row.kind === 'income' ? 'Ingreso' : 'Gasto',
            row.amount.padStart(3, '0').replace(/(..)$/, '.$1'),
            row.description,
            row.method,
            row.category ?? '',
          ]
            .map(quote)
            .join(',')}\r\n`;
          after = row.day;
          lastId = row.id;
        }
        if (rows.length < 500) return;
      }
    }
    res.attachment(`movimientos-${period.slice(0, 7)}.csv`).type('text/csv');
    await pipeline(Readable.from(lines()), res);
  });

  router.post('/bills/:id/pay', async (req, res) => {
    const id = parse(uuid, req.params.id);
    const payment = parse(z.strictObject({ day, method: word }), req.body);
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
      await manager.query(
        `INSERT INTO home.movements(id,owner_id,kind,day,amount,category_id,description,method,notes,document_id,bill_id,actor_id,effective_id)
          VALUES($1,$2,'expense',$3,$4,$5,$6,$7,'',$8,$9,$10,$11)`,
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
        ],
      );
      await manager.query(
        'UPDATE home.bills SET paid=$3 WHERE owner_id=$1 AND id=$2',
        [owner, id, payment.day],
      );
      if (bill.recurrence)
        await manager.query(
          `INSERT INTO home.bills(id,owner_id,series_id,name,category_id,provider,amount,period,due,notes,recurrence,repeat_day,generated_from)
        SELECT $3,owner_id,series_id,name,category_id,provider,amount,to_char(next.month,'YYYY-MM'),
          next.month::date+least(repeat_day,extract(day from next.month+interval '1 month - 1 day')::int)-1,notes,recurrence,repeat_day,id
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
        `WITH ingredients AS (
        SELECT min(value->>'name') AS name,value->>'unit' AS unit,value->>'category' AS category,
          CASE WHEN bool_and(value->>'quantity' IS NOT NULL)
            THEN sum((value->>'quantity')::numeric*meal.servings/recipe.servings)::numeric(14,3) END AS quantity
        FROM home.meals meal JOIN home.recipes recipe ON recipe.owner_id=meal.owner_id AND recipe.id=meal.recipe_id
        CROSS JOIN LATERAL jsonb_array_elements(recipe.ingredients) value
        WHERE meal.owner_id=$1 AND meal.deleted_at IS NULL AND recipe.deleted_at IS NULL AND meal.day BETWEEN $3 AND $4
        GROUP BY lower(value->>'name'),value->>'unit', value->>'category'
      ), planned AS (
        SELECT *,jsonb_build_array(lower(name),unit,category)::text AS key FROM ingredients
      ), removed AS (
        UPDATE home.shopping_items item SET deleted_at=now()
        WHERE item.owner_id=$1 AND item.list_id=$2 AND item.deleted_at IS NULL AND NOT item.bought
          AND item.generation_key IS NOT NULL AND NOT EXISTS(SELECT 1 FROM planned WHERE key=item.generation_key)
      ) INSERT INTO home.shopping_items(id,owner_id,list_id,name,quantity,unit,category,bought,generation_key)
        SELECT gen_random_uuid(),$1,$2,name,quantity,unit,category,false,key FROM planned
      ON CONFLICT(owner_id,list_id,generation_key) WHERE generation_key IS NOT NULL AND deleted_at IS NULL
      DO UPDATE SET quantity=excluded.quantity,name=excluded.name,unit=excluded.unit,category=excluded.category`,
        [owner, list, range.start, range.end],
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
          ? 'AND bill_id IS NULL'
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
