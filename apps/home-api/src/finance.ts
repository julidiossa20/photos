import { randomUUID } from 'node:crypto';
import { homeCountries, homeCountryFor, homeCurrencies } from '@photos/shared';
import type { Router } from 'express';
import type { DataSource, EntityManager } from 'typeorm';
import { z } from 'zod';

const uuid = z.uuid();
const day = z.iso.date();
const title = z.string().trim().min(1).max(160);
const notes = z.string().trim().max(8000).default('');
const nonnegative = z.string().regex(/^(?:0|[1-9]\d{0,14})$/);
const positive = z.string().regex(/^[1-9]\d{0,14}$/);
export const currencyCode = z.enum(homeCurrencies);
export const countryCode = z.enum(homeCountries);
export const moneyContext = {
  currency: currencyCode.optional(),
  country: countryCode.optional(),
};

export const financeRecords = {
  accounts: z.strictObject({
    name: title,
    account_kind: z.enum(['bank', 'cash', 'card']),
    currency: currencyCode,
    country: countryCode,
    opening_balance: z.string().regex(/^(?:0|-?[1-9]\d{0,14})$/),
  }),
  debts: z.strictObject({
    name: title,
    creditor: title,
    ...moneyContext,
    principal: positive,
    installment: positive.nullable().default(null),
    due: day.nullable().default(null),
    notes,
    document_id: uuid.nullable().optional(),
  }),
};

export const balanceSql = `item.opening_balance
  + COALESCE((SELECT sum(CASE kind WHEN 'income' THEN amount ELSE -amount END)
      FROM home.movements WHERE owner_id=item.owner_id AND account_id=item.id AND deleted_at IS NULL),0)
  + COALESCE((SELECT sum(destination_amount) FROM home.transfers
      WHERE owner_id=item.owner_id AND destination_id=item.id AND deleted_at IS NULL),0)
  - COALESCE((SELECT sum(source_amount+fee) FROM home.transfers
      WHERE owner_id=item.owner_id AND source_id=item.id AND deleted_at IS NULL),0)`;

export async function householdBalances(
  manager: EntityManager,
  filters: [
    owner: string,
    month: string,
    country: string | null,
    currency: string | null,
  ],
) {
  return manager.query<
    { country: string | null; currency: string; amount: string }[]
  >(
    `WITH entries AS (
      SELECT currency,country,opening_balance AS amount
      FROM home.accounts WHERE owner_id=$1 AND deleted_at IS NULL
      UNION ALL
      SELECT currency,country,CASE kind WHEN 'income' THEN amount ELSE -amount END
      FROM home.movements WHERE owner_id=$1 AND deleted_at IS NULL
        AND day<$2::date+interval '1 month'
      UNION ALL
      SELECT account.currency,account.country,leg.amount
      FROM home.transfers transfer
      CROSS JOIN LATERAL (VALUES
        (transfer.source_id,-transfer.source_amount-transfer.fee),
        (transfer.destination_id,transfer.destination_amount)
      ) leg(account_id,amount)
      JOIN home.accounts account ON account.owner_id=transfer.owner_id AND account.id=leg.account_id
      WHERE transfer.owner_id=$1 AND transfer.deleted_at IS NULL
        AND transfer.day<$2::date+interval '1 month'
    )
    SELECT country,currency,sum(amount)::text AS amount FROM entries
    WHERE ($3::text IS NULL OR country=$3) AND ($4::text IS NULL OR currency=$4)
    GROUP BY GROUPING SETS ((currency), (country,currency)) ORDER BY country,currency`,
    filters,
  );
}

export const remainingSql = `item.principal - COALESCE((SELECT sum(payment.principal)
  FROM home.debt_payments payment WHERE payment.owner_id=item.owner_id
    AND payment.debt_id=item.id AND payment.deleted_at IS NULL),0)`;

export async function accountFor(
  manager: EntityManager,
  owner: string,
  id: unknown,
  currency: unknown,
  error: (status: number, code: string, message: string) => Error,
) {
  if (typeof id !== 'string') return;
  const [account] = await manager.query(
    'SELECT id,country,currency FROM home.accounts WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL',
    [owner, id],
  );
  if (!account)
    throw error(404, 'HOME_NOT_FOUND', 'No encontramos esa cuenta.');
  if (currency && account.currency !== currency)
    throw error(
      409,
      'HOME_ACCOUNT_CURRENCY',
      'Elige una cuenta en la moneda de la operación.',
    );
  return account;
}

export async function defaultCurrency(manager: EntityManager, owner: string) {
  const [settings] = await manager.query(
    'SELECT currency FROM home.settings WHERE owner_id=$1',
    [owner],
  );
  return (settings?.currency ?? 'COP') as string;
}

type FinanceOptions = {
  db: DataSource;
  scope(): { owner: string; actor: string; authenticated: string };
  error(status: number, code: string, message: string): Error;
  log(
    manager: EntityManager,
    entity: string,
    id: string,
    operation: string,
  ): Promise<void>;
};

const paymentSchema = z.strictObject({
  id: uuid,
  account_id: uuid,
  day,
  principal: nonnegative,
  interest: nonnegative.default('0'),
  fee: nonnegative.default('0'),
  notes,
});
const transferSchema = z.strictObject({
  id: uuid,
  source_id: uuid,
  destination_id: uuid,
  day,
  source_amount: positive,
  destination_amount: positive,
  rate: z
    .string()
    .regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,12})?$/)
    .optional(),
  rate_day: day.optional(),
  fee: nonnegative.default('0'),
  notes,
});

export function financeRoutes(
  router: Router,
  { db, scope, error, log }: FinanceOptions,
) {
  const conflict = (message: string) =>
    error(409, 'HOME_STATE_CHANGED', message);
  const missing = () =>
    error(404, 'HOME_NOT_FOUND', 'No encontramos ese elemento.');
  function parse<T>(schema: z.ZodType<T>, input: unknown): T {
    const result = schema.safeParse(input);
    if (!result.success)
      throw error(
        400,
        'INVALID_HOME_INPUT',
        'Revisa los datos del formulario.',
      );
    return result.data;
  }
  const debtId = (id: unknown) => parse(uuid, id);

  router.post('/transfers', async (req, res) => {
    const transfer = parse(transferSchema, req.body);
    const id = await db.transaction(async (manager) => {
      const { owner, actor, authenticated } = scope();
      const [existing] = await manager.query(
        'SELECT id FROM home.transfers WHERE owner_id=$1 AND id=$2',
        [owner, transfer.id],
      );
      if (existing)
        throw conflict(
          'Esta transferencia ya se registró. Consulta la lista antes de repetirla.',
        );
      const source = await accountFor(
        manager,
        owner,
        transfer.source_id,
        undefined,
        error,
      );
      const destination = await accountFor(
        manager,
        owner,
        transfer.destination_id,
        undefined,
        error,
      );
      if (transfer.source_id === transfer.destination_id)
        throw conflict('Elige dos cuentas distintas.');
      const sameCurrency = source.currency === destination.currency;
      const rate = transfer.rate ?? (sameCurrency ? '1' : undefined);
      const rateDay =
        transfer.rate_day ?? (sameCurrency ? transfer.day : undefined);
      if (!rate || !rateDay || rateDay > transfer.day)
        throw conflict(
          'Indica la tasa y una fecha igual o anterior a la transferencia.',
        );
      const [whole = '0', fraction = ''] = rate.split('.');
      const scale = 10n ** 12n;
      const units = BigInt(whole) * scale + BigInt(fraction.padEnd(12, '0'));
      if (
        units <= 0n ||
        (sameCurrency && units !== scale) ||
        (BigInt(transfer.source_amount) * units + scale / 2n) / scale !==
          BigInt(transfer.destination_amount)
      )
        throw conflict(
          'El importe recibido debe coincidir con la tasa indicada, redondeado a dos decimales.',
        );
      await manager.query(
        `INSERT INTO home.transfers(id,owner_id,source_id,destination_id,day,source_amount,destination_amount,rate,rate_day,fee,notes,actor_id,effective_id)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          transfer.id,
          owner,
          transfer.source_id,
          transfer.destination_id,
          transfer.day,
          transfer.source_amount,
          transfer.destination_amount,
          rate,
          rateDay,
          transfer.fee,
          transfer.notes,
          authenticated,
          actor,
        ],
      );
      await log(manager, 'transfers', transfer.id, 'created');
      return transfer.id;
    });
    res.status(201).json({ id });
  });

  async function reversePayment(
    manager: EntityManager,
    debt: string,
    id: string,
  ) {
    const { owner } = scope();
    const [payment] = await manager.query(
      `WITH reversed AS (UPDATE home.debt_payments SET deleted_at=now()
        WHERE owner_id=$1 AND debt_id=$2 AND id=$3 AND deleted_at IS NULL RETURNING id)
        SELECT id FROM reversed`,
      [owner, debt, id],
    );
    if (!payment)
      throw conflict('Este pago ya fue revertido o no está disponible.');
    const [movement] = await manager.query(
      `WITH reversed AS (UPDATE home.movements SET deleted_at=now()
        WHERE owner_id=$1 AND debt_payment_id=$2 AND deleted_at IS NULL RETURNING id)
        SELECT id FROM reversed`,
      [owner, id],
    );
    if (!movement)
      throw conflict(
        'Falta el movimiento original del pago. Revisa el historial.',
      );
    await log(manager, 'movements', movement.id, 'payment_voided');
    await log(manager, 'debts', debt, 'payment_reversed');
  }

  async function registerPayment(
    manager: EntityManager,
    debt: string,
    payment: z.infer<typeof paymentSchema>,
    replaces: string | null,
  ) {
    const { owner, actor, authenticated } = scope();
    const [item] = await manager.query(
      `SELECT item.*,(${remainingSql})::text AS remaining
        FROM home.debts item WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL FOR UPDATE`,
      [owner, debt],
    );
    if (!item) throw missing();
    const [duplicate] = await manager.query(
      'SELECT id FROM home.debt_payments WHERE owner_id=$1 AND id=$2',
      [owner, payment.id],
    );
    if (duplicate)
      throw conflict(
        'Este pago ya se registró. Consulta el historial antes de repetirlo.',
      );
    await accountFor(manager, owner, payment.account_id, item.currency, error);
    const principal = BigInt(payment.principal);
    const total = principal + BigInt(payment.interest) + BigInt(payment.fee);
    if (
      total <= 0n ||
      total > 999999999999999n ||
      principal > BigInt(item.remaining)
    )
      throw conflict('Revisa el importe total y el capital pendiente.');
    await manager.query(
      `INSERT INTO home.debt_payments(id,owner_id,debt_id,account_id,day,principal,interest,fee,notes,actor_id,effective_id,replaces_id)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        payment.id,
        owner,
        debt,
        payment.account_id,
        payment.day,
        payment.principal,
        payment.interest,
        payment.fee,
        payment.notes,
        authenticated,
        actor,
        replaces,
      ],
    );
    const movement = randomUUID();
    await manager.query(
      `INSERT INTO home.movements(id,owner_id,kind,day,amount,description,method,notes,actor_id,effective_id,currency,country,account_id,debt_payment_id,debt_principal)
       VALUES($1,$2,'expense',$3,$4,$5,'',$6,$7,$8,$9,$10,$11,$12,$13)`,
      [
        movement,
        owner,
        payment.day,
        total.toString(),
        item.name,
        payment.notes,
        authenticated,
        actor,
        item.currency,
        item.country,
        payment.account_id,
        payment.id,
        payment.principal,
      ],
    );
    await log(manager, 'movements', movement, 'created');
    await log(manager, 'debts', debt, replaces ? 'payment_corrected' : 'paid');
  }

  router.post('/debts/:id/payments', async (req, res) => {
    const debt = debtId(req.params.id);
    const payment = parse(paymentSchema, req.body);
    await db.transaction((manager) =>
      registerPayment(manager, debt, payment, null),
    );
    res.status(201).json({ id: payment.id });
  });
  router.post('/debts/:id/payments/:payment/reverse', async (req, res) => {
    const debt = debtId(req.params.id);
    const payment = debtId(req.params.payment);
    await db.transaction((manager) => reversePayment(manager, debt, payment));
    res.sendStatus(204);
  });
  router.post('/debts/:id/payments/:payment/correct', async (req, res) => {
    const debt = debtId(req.params.id);
    const previous = debtId(req.params.payment);
    const payment = parse(paymentSchema, req.body);
    await db.transaction(async (manager) => {
      await reversePayment(manager, debt, previous);
      await registerPayment(manager, debt, payment, previous);
    });
    res.status(201).json({ id: payment.id });
  });
}

export async function applyMoneyContext(
  manager: EntityManager,
  owner: string,
  change: Record<string, unknown>,
  previous?: { currency: string; country: string },
) {
  change.currency ??=
    previous?.currency ?? (await defaultCurrency(manager, owner));
  change.country ??=
    previous && previous.currency === change.currency
      ? previous.country
      : homeCountryFor(String(change.currency));
}
