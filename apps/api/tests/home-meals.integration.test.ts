import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config/env.js';
import { testDatabaseTemplate } from './migrate-test-db.js';

const url = process.env.TEST_DATABASE_URL;
const prefix = '/api/v1';
const home = `${prefix}/home`;
const origin = 'http://localhost:5173';
const headers = { Origin: origin, 'X-CSRF-Protection': '1' };

it.skipIf(!url)(
  'planifica menús por momentos, los copia y genera la compra sin duplicar',
  async () => {
    if (!url) throw new Error('Se requiere una base de pruebas dedicada.');
    const template = await testDatabaseTemplate(url);
    const fixture = await template.clone();
    try {
      const { db } = fixture;
      const config = readConfig({
        NODE_ENV: 'test',
        DATABASE_URL: fixture.url,
        WEB_ORIGINS: origin,
        LOG_LEVEL: 'silent',
        JWT_SECRET: randomBytes(32).toString('base64url'),
      });
      const { app } = createApp(config, db);
      const agent = request.agent(app);
      const account = {
        email: `${randomUUID()}@example.test`,
        password: 'passphrase-test-only',
      };
      await db.query(
        'UPDATE family_registration SET enabled = true WHERE singleton',
      );
      await agent
        .post(`${prefix}/auth/web/register`)
        .set(headers)
        .send({ ...account, name: 'Administración' })
        .expect(204);
      await db.query(
        "UPDATE users SET state='active',role='ADMIN' WHERE email=$1",
        [account.email],
      );
      await agent
        .post(`${prefix}/auth/web/login`)
        .set(headers)
        .send(account)
        .expect(204);
      await agent
        .patch(`${prefix}/family/mode`)
        .set(headers)
        .send({ admin: true })
        .expect(204);
      const create = async (group: string, data: Record<string, unknown>) =>
        (
          await agent
            .post(`${home}/${group}`)
            .set(headers)
            .send(data)
            .expect(201)
        ).body.id as string;
      const meal = (id: string) =>
        db
          .query('SELECT title,slot,slot_label FROM home.meals WHERE id=$1', [
            id,
          ])
          .then(([row]) => row);

      const recipe = await create('recipes', {
        name: 'Arroz con leche',
        servings: 2,
        ingredients: [
          { name: 'Arroz', quantity: '0.5', unit: 'kg', category: 'Despensa' },
          { name: 'Leche', quantity: '1', unit: 'l', category: 'Lácteos' },
          { name: 'Leche', quantity: '2', unit: 'taza', category: 'Lácteos' },
          {
            name: 'Canela',
            quantity: null,
            unit: 'rama',
            category: 'Especias',
          },
        ],
      });
      const lunch = await create('meals', {
        day: '2026-03-02',
        slot: 'lunch',
        recipe_id: recipe,
        servings: 4,
      });
      expect(await meal(lunch)).toEqual({
        title: 'Arroz con leche',
        slot: 'lunch',
        slot_label: '',
      });
      await create('meals', {
        day: '2026-03-03',
        slot: 'dinner',
        title: 'Postre',
        recipe_id: recipe,
        servings: 2,
      });
      const other = await create('meals', {
        day: '2026-03-03',
        slot: 'other',
        slot_label: 'Merienda tardía',
        servings: 1,
      });
      expect(await meal(other)).toEqual({
        title: '',
        slot: 'other',
        slot_label: 'Merienda tardía',
      });
      const snack = await create('meals', {
        day: '2026-03-03',
        slot: 'snack',
        slot_label: 'Se descarta',
        title: 'Fruta',
        servings: 1,
      });
      expect(await meal(snack)).toEqual({
        title: 'Fruta',
        slot: 'snack',
        slot_label: '',
      });
      await create('meals', {
        day: '2026-03-03',
        slot: 'breakfast',
        title: 'Café',
        servings: 1,
      });
      await agent
        .patch(`${home}/meals/${snack}`)
        .set(headers)
        .send({
          day: '2026-03-03',
          slot: 'snack',
          title: '',
          recipe_id: recipe,
          servings: 1,
        })
        .expect(204);
      expect(await meal(snack)).toEqual({
        title: 'Arroz con leche',
        slot: 'snack',
        slot_label: '',
      });
      await agent
        .post(`${home}/meals`)
        .set(headers)
        .send({ day: '2026-03-03', slot: 'brunch', servings: 1 })
        .expect(400);

      const listed = await agent
        .get(home)
        .query({
          view: 'meals',
          group: 'meals',
          from: '2026-03-02',
          to: '2026-03-03',
        })
        .expect(200);
      expect(
        listed.body.data.meals.map(
          (item: { day: string; slot: string }) => `${item.day}:${item.slot}`,
        ),
      ).toEqual([
        '2026-03-02:lunch',
        '2026-03-03:breakfast',
        '2026-03-03:snack',
        '2026-03-03:dinner',
        '2026-03-03:other',
      ]);

      const shopping = await agent
        .post(`${home}/meals/shopping`)
        .set(headers)
        .send({ start: '2026-03-02', end: '2026-03-03' })
        .expect(200);
      expect(shopping.body).toEqual({
        items: [
          expect.objectContaining({
            name: 'Arroz',
            quantity: '1750',
            unit: 'g',
            meals: 3,
          }),
          expect.objectContaining({
            name: 'Canela',
            quantity: null,
            unit: 'rama',
            meals: 3,
          }),
          expect.objectContaining({
            name: 'Leche',
            quantity: '3500',
            unit: 'ml',
            category: 'Lácteos',
            meals: 3,
          }),
          expect.objectContaining({
            name: 'Leche',
            quantity: '7',
            unit: 'taza',
          }),
        ],
        unplanned: 2,
      });
      expect(shopping.body.items[0].key).toBe(
        '["2026-03-02", "2026-03-03", "arroz", "g", "Despensa"]',
      );
      await agent
        .post(`${home}/meals/shopping`)
        .set(headers)
        .send({ start: '2026-03-01', end: '2026-04-01' })
        .expect(400);

      const list = await create('shopping_lists', { name: 'Semana' });
      const manual = await create('shopping_items', {
        list_id: list,
        name: 'Arroz',
        quantity: '1',
        unit: 'kg',
        category: 'Despensa',
      });
      const commit = (items: unknown[]) =>
        agent
          .post(`${home}/shopping_lists/${list}/from-meals`)
          .set(headers)
          .send({ start: '2026-03-02', end: '2026-03-03', items });
      await commit(shopping.body.items).expect(200, {
        added: 4,
        updated: 0,
        skipped: 0,
      });
      const [milk] = await db.query(
        "SELECT id FROM home.shopping_items WHERE list_id=$1 AND unit='ml'",
        [list],
      );
      await agent
        .patch(`${home}/shopping_items/${milk.id}`)
        .set(headers)
        .send({
          list_id: list,
          name: 'Leche',
          quantity: '3500',
          unit: 'ml',
          category: 'Lácteos',
          bought: true,
        })
        .expect(204);
      await agent
        .patch(`${home}/meals/${lunch}`)
        .set(headers)
        .send({
          day: '2026-03-02',
          slot: 'lunch',
          recipe_id: recipe,
          servings: 2,
        })
        .expect(204);
      const again = await agent
        .post(`${home}/meals/shopping`)
        .set(headers)
        .send({ start: '2026-03-02', end: '2026-03-03' })
        .expect(200);
      await commit(
        again.body.items.map((item: { key: string }) => ({
          ...item,
          key: 'ignorada',
        })),
      ).expect(200, { added: 0, updated: 3, skipped: 1 });
      expect(
        await db.query(
          `SELECT name,quantity::text,unit,bought,generation_key IS NULL AS manual
          FROM home.shopping_items WHERE list_id=$1 AND deleted_at IS NULL ORDER BY manual,unit,name`,
          [list],
        ),
      ).toEqual([
        {
          name: 'Arroz',
          quantity: '1250.000',
          unit: 'g',
          bought: false,
          manual: false,
        },
        {
          name: 'Leche',
          quantity: '3500.000',
          unit: 'ml',
          bought: true,
          manual: false,
        },
        {
          name: 'Canela',
          quantity: null,
          unit: 'rama',
          bought: false,
          manual: false,
        },
        {
          name: 'Leche',
          quantity: '5.000',
          unit: 'taza',
          bought: false,
          manual: false,
        },
        {
          name: 'Arroz',
          quantity: '1.000',
          unit: 'kg',
          bought: false,
          manual: true,
        },
      ]);
      expect(
        await db.query(
          'SELECT deleted_at FROM home.shopping_items WHERE id=$1',
          [manual],
        ),
      ).toEqual([{ deleted_at: null }]);

      const copy = (body: Record<string, unknown>) =>
        agent.post(`${home}/meals/copy`).set(headers).send(body);
      const source = { start: '2026-03-02', end: '2026-03-03' };
      await create('meals', {
        day: '2026-03-09',
        slot: 'lunch',
        recipe_id: recipe,
        servings: 2,
      });
      await create('meals', {
        day: '2026-03-10',
        slot: 'breakfast',
        title: 'Tostadas',
        servings: 1,
      });
      await copy({ ...source, destination: '2026-03-03' }).expect(400);
      await copy({
        start: '2026-03-01',
        end: '2026-04-01',
        destination: '2026-05-01',
      }).expect(400);
      await copy({
        ...source,
        destination: '2026-03-09',
        preview: true,
      }).expect(200, { source: 5, destination: 2, duplicates: 1 });
      await copy({ ...source, destination: '2026-03-09' }).expect(200, {
        copied: 4,
        skipped: 1,
        replaced: 0,
      });
      await copy({
        ...source,
        destination: '2026-03-09',
        replace: true,
      }).expect(200, { copied: 5, skipped: 0, replaced: 6 });
      expect(
        await db.query(
          `SELECT to_char(day,'YYYY-MM-DD') AS day,slot,slot_label,title FROM home.meals
          WHERE day BETWEEN '2026-03-09' AND '2026-03-10' AND deleted_at IS NULL ORDER BY day,slot`,
        ),
      ).toEqual([
        {
          day: '2026-03-09',
          slot: 'lunch',
          slot_label: '',
          title: 'Arroz con leche',
        },
        { day: '2026-03-10', slot: 'breakfast', slot_label: '', title: 'Café' },
        { day: '2026-03-10', slot: 'dinner', slot_label: '', title: 'Postre' },
        {
          day: '2026-03-10',
          slot: 'other',
          slot_label: 'Merienda tardía',
          title: '',
        },
        {
          day: '2026-03-10',
          slot: 'snack',
          slot_label: '',
          title: 'Arroz con leche',
        },
      ]);
      expect(
        await db.query(
          "SELECT count(*)::int AS removed FROM home.meals WHERE day BETWEEN '2026-03-09' AND '2026-03-10' AND deleted_at IS NOT NULL",
        ),
      ).toEqual([{ removed: 6 }]);
    } finally {
      await fixture.dispose();
      await template.dispose();
    }
  },
);

it.skipIf(!url)(
  'amplía los momentos de comida sin alterar los menús existentes',
  async () => {
    if (!url) throw new Error('Se requiere una base de pruebas dedicada.');
    const migration = 'HomeMealMoments1760000062000';
    const template = await testDatabaseTemplate(url, migration);
    const fixture = await template.clone();
    try {
      const { db } = fixture;
      const owner = randomUUID();
      const id = randomUUID();
      await db.query(
        "INSERT INTO public.users(id,email,name,password_hash) VALUES($1,'menus@example.invalid','Ejemplo','fixture')",
        [owner],
      );
      await db.query(
        'INSERT INTO public.libraries(id,personal_owner) VALUES($1,$1) ON CONFLICT DO NOTHING',
        [owner],
      );
      await db.query(
        `INSERT INTO home.meals(id,owner_id,title,day,slot,servings,notes,favorite)
        VALUES($1,$2,'Sopa','2026-03-02','dinner',2,'Sin sal',true)`,
        [id, owner],
      );
      const read = () =>
        db.query(
          "SELECT to_jsonb(item)-'slot_label' AS item FROM home.meals item WHERE id=$1",
          [id],
        );
      const before = await read();
      expect((await db.runMigrations()).map(({ name }) => name)).toEqual([
        migration,
      ]);
      expect(await read()).toEqual(before);
      expect(
        await db.query('SELECT slot_label FROM home.meals WHERE id=$1', [id]),
      ).toEqual([{ slot_label: '' }]);
      await db.query(
        "UPDATE home.meals SET slot='late_snack',slot_label='' WHERE id=$1",
        [id],
      );
      await expect(
        db.query('UPDATE home.meals SET slot_label=$2 WHERE id=$1', [
          id,
          'x'.repeat(61),
        ]),
      ).rejects.toThrow();
      await db.undoLastMigration();
      expect(
        await db.query('SELECT slot,title FROM home.meals WHERE id=$1', [id]),
      ).toEqual([{ slot: 'other', title: 'Sopa' }]);
    } finally {
      await fixture.dispose();
      await template.dispose();
    }
  },
);
