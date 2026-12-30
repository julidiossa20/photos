import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { testDatabaseTemplate } from './migrate-test-db.js';

const url = process.env.TEST_DATABASE_URL;

it.skipIf(!url)(
  'conserva los datos financieros al actualizar una base anterior',
  async () => {
    if (!url) throw new Error('Se requiere una base de pruebas dedicada.');
    const migration = 'HomeFinance1760000035000';
    const template = await testDatabaseTemplate(url, migration);
    const fixture = await template.clone();
    const { db } = fixture;
    try {
      const [{ id: owner }] = await db.query(
        'SELECT id FROM libraries WHERE personal_owner IS NULL',
      );
      const [payment, bill, category, budget, goal, actor, member] = Array.from(
        { length: 7 },
        () => randomUUID(),
      );
      await db.query(
        "INSERT INTO home.settings(owner_id,currency) VALUES($1,'EUR')",
        [owner],
      );
      await db.query(
        "INSERT INTO home.categories(id,owner_id,name) VALUES($1,$2,'Suministros')",
        [category, owner],
      );
      await db.query(
        `INSERT INTO home.bills(id,owner_id,series_id,name,category_id,provider,amount,period,due,paid,notes)
      VALUES($1,$2,$1,'Luz',$3,'Prueba',4589,'','2026-01-31','2026-01-30','')`,
        [bill, owner, category],
      );
      await db.query(
        `INSERT INTO home.movements(id,owner_id,kind,day,amount,description,method,notes,bill_id,actor_id,effective_id,deleted_at)
      VALUES($1,$2,'expense','2026-01-30',4589,'Luz','','',$3,$4,$5,'2026-01-30T12:15:00.123456Z')`,
        [payment, owner, bill, actor, member],
      );
      await db.query(
        "INSERT INTO home.budgets(id,owner_id,month,category_id,amount) VALUES($1,$2,'2026-01-01',$3,12000)",
        [budget, owner, category],
      );
      await db.query(
        "INSERT INTO home.goals(id,owner_id,name,description,target,status) VALUES($1,$2,'Ahorro','',50102,'active')",
        [goal, owner],
      );
      await db.query(
        `INSERT INTO home.activity(owner_id,actor_id,effective_id,entity,resource_id,operation)
      VALUES($1,$2,$3,'bills',$4,'paid_reversed')`,
        [owner, actor, member, bill],
      );

      const financial = ['movements', 'bills', 'budgets', 'goals'];
      const read = (table: string) =>
        `SELECT to_jsonb(item)-'currency'-'country'-'account_id'-'debt_payment_id'-'debt_principal' AS item FROM home.${table} item ORDER BY id`;
      const before = await Promise.all(
        financial.map((table) => db.query(read(table))),
      );
      const activity = await db.query(
        'SELECT * FROM home.activity ORDER BY id',
      );
      expect((await db.runMigrations()).map(({ name }) => name)).toEqual([
        migration,
        'HomeRecipeImages1760000036000',
        'CloseFamilyRegistration1760000046000',
        'UploadLimits1760000047000',
        'Presentations1760000048000',
        'Analysis1760000049000',
      ]);
      for (const [index, table] of financial.entries()) {
        expect(await db.query(read(table))).toEqual(before[index]);
        expect(
          await db.query(`SELECT currency,country FROM home.${table}`),
        ).toEqual([{ currency: 'EUR', country: 'ES' }]);
      }
      expect(await db.query('SELECT * FROM home.activity ORDER BY id')).toEqual(
        activity,
      );
    } finally {
      await fixture.dispose();
      await template.dispose();
    }
  },
  60_000,
);
