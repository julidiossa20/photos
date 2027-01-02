import {
  type ApplicationId,
  type FormIssue,
  formIssues,
  ingredientUnits,
} from '@photos/shared';
import type { DataSource, EntityManager } from 'typeorm';
import type { z } from 'zod';
import { accountFor, applyMoneyContext } from './finance.js';
import { expandBills } from './schedules.js';

import { contextualFinance, type Screen, screens } from './schemas.js';

type Scope = {
  owner: string;
  actor: string;
  authenticated: string;
  role: string;
  applications: ApplicationId[];
};
export type Options = {
  db: DataSource;
  scope(): Scope;
  error(
    status: number,
    code: string,
    message: string,
    issues?: FormIssue[],
  ): Error;
};
export const windowStart = () => `${new Date().toISOString().slice(0, 7)}-01`;
export const shiftDay = (date: string, days: number) => {
  const axis = new Date(`${date}T12:00:00Z`);
  axis.setUTCDate(axis.getUTCDate() + days);
  return axis.toISOString().slice(0, 10);
};
export const shiftMonth = (month: string, count: number) => {
  const axis = new Date(`${month}T12:00:00Z`);
  axis.setUTCMonth(axis.getUTCMonth() + count);
  return `${axis.toISOString().slice(0, 7)}-01`;
};

export function createHomeServices({ db, scope, error }: Options) {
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
    if (group === 'bills') {
      await manager.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1,37))',
        [owner],
      );
      if (
        !creating &&
        (
          await manager.query(
            'SELECT 1 FROM home.bills WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL AND NOT cancelled AND paid IS NULL FOR UPDATE',
            [owner, id],
          )
        ).length === 0
      )
        throw conflict('La factura ya no se puede editar.');
      if (change.amount && !change.received)
        change.received =
          change.issued ?? new Date().toISOString().slice(0, 10);
    }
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
    if (group === 'meals') {
      if (change.slot !== 'other') change.slot_label = '';
      if (!change.title && typeof change.recipe_id === 'string') {
        const [recipe] = await manager.query(
          'SELECT name FROM home.recipes WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL',
          [owner, change.recipe_id],
        );
        if (recipe) change.title = recipe.name;
      }
    }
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
        `SELECT ${group === 'bills' ? 'paid IS NOT NULL OR cancelled AS locked, due::text AS previous_due' : '(bill_id IS NOT NULL OR debt_payment_id IS NOT NULL) AS locked'} FROM home.${group} WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL FOR UPDATE`,
        [owner, id],
      );
      if (
        group === 'bills' &&
        current?.previous_due !== change.due &&
        change.due
      ) {
        change.repeat_day = Number(String(change.due).slice(-2));
        const [taken] = await manager.query(
          `SELECT 1 FROM home.bills other JOIN home.bills item ON item.owner_id=other.owner_id AND item.id=$2
          WHERE other.owner_id=$1 AND other.series_id=item.series_id AND other.id<>item.id AND other.due=$3 AND other.deleted_at IS NULL`,
          [owner, id, change.due],
        );
        if (taken)
          throw conflict(
            'Otro vencimiento de esta programación ya tiene esa fecha. Elige un día distinto.',
          );
      }
      if (current?.locked)
        throw conflict(
          'Este registro corresponde a un pago. Corrígelo desde el registro original.',
        );
    }
    if (
      group === 'shopping_items' &&
      change.unit &&
      !ingredientUnits.some((unit) => unit === change.unit)
    ) {
      if (creating) throw conflict('Selecciona una unidad de la lista.');
      const [legacy] = await manager.query(
        'SELECT unit FROM home.shopping_items WHERE owner_id=$1 AND id=$2 AND deleted_at IS NULL',
        [owner, id],
      );
      if (legacy?.unit !== change.unit)
        throw conflict('Selecciona una unidad de la lista.');
    }
    if (group === 'bills') {
      if (creating) {
        change.scheduled_due = change.due;
        if (change.amount_type === 'fixed' && !change.expected_amount)
          change.expected_amount = change.amount;
        if (
          change.amount_type === 'fixed' &&
          change.recurrence &&
          !change.expected_amount
        )
          throw conflict(
            'Introduce un importe habitual o utiliza la opción variable.',
          );
        if (change.recurrence)
          change.schedule = {
            name: change.name,
            provider: change.provider,
            currency: change.currency,
            country: change.country,
            category_id: change.category_id ?? null,
            frequency: change.recurrence,
            anchor: change.due,
            reference: Number(String(change.due).slice(-2)),
            type: change.amount_type,
            estimate: change.expected_amount,
            notes: change.notes,
            reminder: change.reminder_days,
            state: 'active',
          };
      } else {
        change.customized = true;
        delete change.recurrence;
      }
    }
    if (group === 'bills' && creating) {
      change.series_id = id;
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
    const [stored] = await manager
      .query(`WITH stored AS (${statement}) SELECT id FROM stored`, [
        owner,
        id,
        ...values,
      ])
      .catch((failure: { driverError?: { code?: string } }) => {
        if (failure.driverError?.code === '23505')
          throw conflict('Ya existe un registro equivalente.');
        throw failure;
      });
    if (!stored) {
      if (creating) throw conflict('Ya existe un registro equivalente.');
      throw missing();
    }
    if (group === 'bills' && creating && change.recurrence)
      await expandBills(manager, owner, id);
    if (recipeImage !== undefined)
      await manager.query(
        `INSERT INTO home.recipe_images(owner_id,recipe_id,image) VALUES($1,$2,$3)
          ON CONFLICT(owner_id,recipe_id) DO UPDATE SET image=excluded.image`,
        [owner, id, recipeImage],
      );
    await log(manager, group, id, creating ? 'created' : 'updated');
  }

  return {
    db,
    scope,
    error,
    invalid,
    missing,
    conflict,
    parse,
    screen,
    log,
    requireLink,
    reference,
    save,
  };
}
export type HomeServices = ReturnType<typeof createHomeServices>;
