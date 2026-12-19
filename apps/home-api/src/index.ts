import { randomUUID } from 'node:crypto';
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
  contributions: z.strictObject({ goal_id: uuid, amount, day, notes }),
  events: z.strictObject({ title, day, notes }),
} as const;
type Screen = keyof typeof screens;
const names = Object.keys(screens) as Screen[];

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
const windowStart = () => new Date().toISOString().slice(0, 7) + '-01';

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
      const rows = await Promise.all(
        names.map(async (group) => {
          const columns =
            group === 'movements' || group === 'bills'
              ? "to_jsonb(item) - 'document_id' || jsonb_build_object('document_id',CASE WHEN $3 AND EXISTS (SELECT 1 FROM family_scope.documents doc WHERE doc.id=item.document_id AND doc.state='published' AND doc.trashed_at IS NULL) THEN item.document_id END)"
              : group === 'recipes'
                ? "to_jsonb(item) - 'picture_id' || jsonb_build_object('picture_id',CASE WHEN $3 AND EXISTS (SELECT 1 FROM family_scope.media photo WHERE photo.id=item.picture_id AND photo.trashed_at IS NULL) THEN item.picture_id END)"
                : 'to_jsonb(item)';
          const dated: Partial<Record<Screen, string>> = {
            meals: 'day',
            movements: 'day',
            budgets: 'month',
            events: 'day',
          };
          const field = dated[group];
          const clause = field
            ? `AND item.${field}>=$2::date AND item.${field}<$2::date+interval '1 month'`
            : '';
          const order =
            (
              {
                meals: 'day,slot,title',
                movements: 'day DESC,id',
                bills: 'due,id',
                events: 'day,title',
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
          const matching =
            group === 'movements'
              ? "AND ($4::text IS NULL OR strpos(lower(concat_ws(' ',description,method,notes)),lower($4))>0)"
              : '';
          const parameters = columns.includes('$3')
            ? [
                owner,
                selected.month,
                group === 'recipes' ? photos : documents,
                ...(group === 'movements' ? [selected.q ?? null] : []),
              ]
            : field
              ? [owner, selected.month]
              : [owner];
          const period =
            columns.includes('$3') && !field ? 'AND $2::date IS NOT NULL' : '';
          const result: { item: unknown }[] = await manager.query(
            `SELECT ${object} AS item FROM home.${group} item
          WHERE owner_id=$1 AND deleted_at IS NULL ${clause} ${period} ${matching} ORDER BY ${order} LIMIT 500`,
            parameters,
          );
          return [group, result.map(({ item }) => item)];
        }),
      );
      const summary = await manager.query(
        `WITH periods AS (
          SELECT generate_series($2::date-interval '5 months',$2::date,interval '1 month')::date AS month
        ) SELECT to_char(period.month,'YYYY-MM') AS month,
          COALESCE(sum(item.amount) FILTER(WHERE kind='income'),0)::text AS income,
          COALESCE(sum(item.amount) FILTER(WHERE kind='expense'),0)::text AS expenses
        FROM periods period LEFT JOIN home.movements item ON item.owner_id=$1 AND item.deleted_at IS NULL
          AND item.day>=period.month AND item.day<period.month+interval '1 month'
        GROUP BY period.month ORDER BY period.month`,
        [owner, selected.month],
      );
      const categories = await manager.query(
        `SELECT item.category_id, COALESCE(category.name,'Sin categoría') AS name, sum(item.amount)::text AS amount
        FROM home.movements item LEFT JOIN home.categories category ON item.category_id=category.id AND category.owner_id=item.owner_id
        WHERE item.owner_id=$1 AND item.deleted_at IS NULL AND item.kind='expense'
          AND item.day>=$2::date AND item.day<$2::date+interval '1 month'
        GROUP BY item.category_id,category.name ORDER BY sum(item.amount) DESC`,
        [owner, selected.month],
      );
      const goalTotals = await manager.query(
        'SELECT goal_id,sum(amount)::text AS amount FROM home.contributions WHERE owner_id=$1 AND deleted_at IS NULL GROUP BY goal_id',
        [owner],
      );
      return {
        data: Object.fromEntries(rows),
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
    const rows: {
      day: string;
      kind: string;
      amount: string;
      description: string;
      method: string;
      category: string | null;
    }[] = await db.query(
      `SELECT item.day::text,kind,amount::text,description,method,category.name AS category
      FROM home.movements item LEFT JOIN home.categories category ON item.category_id=category.id AND category.owner_id=item.owner_id
      WHERE item.owner_id=$1 AND item.deleted_at IS NULL AND item.day>=$2::date AND item.day<$2::date+interval '1 month'
      ORDER BY item.day,item.id LIMIT 10000`,
      [scope().owner, period],
    );
    const quote = (value: string) =>
      `"${value.replace(/^(?=[=+@\t\r-])/, "'").replaceAll('"', '""')}"`;
    const lines = rows.map(
      ({ day, kind, amount, description, method, category }) =>
        [
          day,
          kind === 'income' ? 'Ingreso' : 'Gasto',
          amount.padStart(3, '0').replace(/(..)$/, '.$1'),
          description,
          method,
          category ?? '',
        ]
          .map(quote)
          .join(','),
    );
    res
      .attachment(`movimientos-${period.slice(0, 7)}.csv`)
      .type('text/csv')
      .send(
        ['Fecha,Tipo,Importe,Descripción,Método,Categoría', ...lines].join(
          '\r\n',
        ),
      );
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
      if (bill.paid) return;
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
          `INSERT INTO home.bills(id,owner_id,series_id,name,category_id,provider,amount,period,due,notes,recurrence,repeat_day)
        SELECT $3,owner_id,series_id,name,category_id,provider,amount,to_char(next.month,'YYYY-MM'),
          next.month::date+least(repeat_day,extract(day from next.month+interval '1 month - 1 day')::int)-1,notes,recurrence,repeat_day
        FROM home.bills CROSS JOIN LATERAL
          (SELECT date_trunc('month',due)+make_interval(months=>recurrence) AS month) next
        WHERE owner_id=$1 AND id=$2 ON CONFLICT(owner_id,series_id,due) DO NOTHING`,
          [owner, id, randomUUID()],
        );
      await log(manager, 'bills', id, 'paid');
    });
    res.sendStatus(204);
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
      ) INSERT INTO home.shopping_items(id,owner_id,list_id,name,quantity,unit,category,bought)
        SELECT gen_random_uuid(),$1,$2,name,quantity,unit,category,false FROM ingredients candidate
        WHERE NOT EXISTS (SELECT 1 FROM home.shopping_items item WHERE item.owner_id=$1 AND item.list_id=$2
          AND item.deleted_at IS NULL AND (lower(item.name),item.unit,item.category)=(lower(candidate.name),candidate.unit,candidate.category))`,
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
