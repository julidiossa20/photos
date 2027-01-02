import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config/env.js';
import { makeDataSource } from '../src/database/data-source.js';
import {
  exportLibrary,
  verifyLibraryExport,
} from '../src/modules/backup/library.js';
import { restoreLibrary } from '../src/modules/backup/restore.js';
import { processDocuments } from '../src/modules/documents/processing.js';
import { initializeVolume } from '../src/modules/storage/volume.js';
import { jpeg } from './fixtures/jpeg.js';
import { testDatabaseTemplate } from './migrate-test-db.js';

const url = process.env.TEST_DATABASE_URL;
const prefix = '/api/v1';
const documents = `${prefix}/documents`;
const origin = 'http://localhost:5173';
const headers = { Origin: origin, 'X-CSRF-Protection': '1' };

// Part of the flow uploads a photo, so it needs ExifTool and FFprobe like media.
it.skipIf(!url || process.env.METADATA_TEST_TOOLS !== '1')(
  'protege Documents y Home con el rol restringido y verifica su exportación familiar',
  async () => {
    if (!url) throw new Error('Se requiere una base de pruebas dedicada.');
    const template = await testDatabaseTemplate(url);
    const fixture = await template.clone();
    const { db } = fixture;
    await db.query(
      'UPDATE family_registration SET enabled = true WHERE singleton',
    );
    const root = await mkdtemp(join(tmpdir(), 'photos-documents-'));
    const storage = { root, volumeId: randomUUID(), maxBytes: 1024 * 1024 };
    const restrictedUrl = new URL(fixture.url);
    const appPassword = randomBytes(24).toString('hex');
    restrictedUrl.username = 'photos_app';
    restrictedUrl.password = appPassword;
    const config = readConfig({
      NODE_ENV: 'test',
      DATABASE_URL: restrictedUrl.href,
      WEB_ORIGINS: origin,
      LOG_LEVEL: 'silent',
      JWT_SECRET: randomBytes(32).toString('base64url'),
      MEDIA_ROOT: root,
      MEDIA_VOLUME_ID: storage.volumeId,
      MEDIA_MAX_BYTES: String(storage.maxBytes),
    });
    const restricted = makeDataSource(config);
    try {
      await initializeVolume(storage);
      await db.query(
        'DO $$ BEGIN CREATE ROLE photos_app; EXCEPTION WHEN duplicate_object THEN NULL; END $$',
      );
      await db.query(`ALTER ROLE photos_app LOGIN PASSWORD '${appPassword}'`);
      await db.query(
        await readFile(
          new URL(
            '../../../infrastructure/postgres/photos-app-grants.sql',
            import.meta.url,
          ),
          'utf8',
        ),
      );
      await restricted.initialize();
      expect(
        await restricted.query(
          'SELECT current_user AS role, session_user AS principal',
        ),
      ).toEqual([{ role: 'photos_app', principal: 'photos_app' }]);
      const { app } = createApp(config, restricted);
      await request(app).get(`${prefix}/ready`).expect(200);
      await db.query('REVOKE SELECT ON family_scope.documents FROM photos_app');
      await request(app).get(`${prefix}/ready`).expect(503);
      await db.query('GRANT SELECT ON family_scope.documents TO photos_app');

      async function register(name: string) {
        const agent = request.agent(app);
        const account = {
          email: `${randomUUID()}@example.test`,
          password: 'passphrase-test-only',
        };
        await agent
          .post(`${prefix}/auth/web/register`)
          .set(headers)
          .send({ ...account, name })
          .expect(204);
        const [{ id }] = await db.query('SELECT id FROM users WHERE email=$1', [
          account.email,
        ]);
        return {
          id: id as string,
          agent,
          login: () =>
            agent
              .post(`${prefix}/auth/web/login`)
              .set(headers)
              .send(account)
              .expect(204),
        };
      }

      const admin = await register('Administración');
      const member = await register('Miembro');
      await db.query(
        "UPDATE users SET state='active',role='ADMIN' WHERE id=$1",
        [admin.id],
      );
      await admin.login();
      const applications = `${prefix}/auth/applications`;
      const home = `${prefix}/home`;
      async function expectApplications(expected: string[], managing: boolean) {
        expect(
          (await admin.agent.get(`${prefix}/family`).expect(200)).body,
        ).toMatchObject({
          admin: managing,
          applications: expected,
        });
        expect((await admin.agent.get(applications).expect(200)).body).toEqual({
          applications: expected,
          canManage: managing,
        });
      }
      const chooseMode = (enabled: boolean) =>
        admin.agent
          .patch(`${prefix}/family/mode`)
          .set(headers)
          .send({ admin: enabled })
          .expect(204);
      const assignHome = (enabled: boolean) =>
        admin.agent
          .patch(`${applications}/accounts/${admin.id}`)
          .set(headers)
          .send({ application: 'home', enabled });

      // The personal profile gets Photos by default, like any member.
      await expectApplications(['photos'], false);
      await admin.agent.get(`${prefix}/media`).expect(200);
      for (const route of [documents, home]) {
        const denied = await admin.agent.get(route).expect(403);
        expect(denied.body.error.code).toBe('APPLICATION_ACCESS_DENIED');
      }
      await assignHome(true).expect(403);
      await chooseMode(true);
      await expectApplications(['photos', 'documents', 'home'], true);
      const ownGrants = async () => {
        const accounts = (
          await admin.agent.get(`${applications}/accounts`).expect(200)
        ).body;
        return accounts.find(({ id }: { id: string }) => id === admin.id)
          ?.applications;
      };
      expect(await ownGrants()).toEqual(['photos']);
      await assignHome(true).expect(204);
      expect(await ownGrants()).toEqual(['home', 'photos']);
      await chooseMode(false);
      await expectApplications(['photos', 'home'], false);
      await admin.agent.get(home).expect(200);
      await admin.agent.get(`${prefix}/media`).expect(200);
      await admin.agent.get(documents).expect(403);
      await chooseMode(true);
      await assignHome(false).expect(204);
      await chooseMode(false);
      await expectApplications(['photos'], false);
      await admin.agent.get(home).expect(403);
      await chooseMode(true);
      await expectApplications(['photos', 'documents', 'home'], true);
      await admin.agent
        .post(`${prefix}/family/accounts/${member.id}`)
        .set(headers)
        .send({ action: 'approve' })
        .expect(204);
      await member.login();
      await member.agent.get(home).expect(403);
      for (const view of [
        'start',
        'meals',
        'recipes',
        'shopping',
        'money',
        'bills',
        'budgets',
        'goals',
        'calendar',
        'accounts',
        'debts',
        'settings',
      ]) {
        await admin.agent.get(home).query({ view }).expect(200);
      }
      const bill = (
        await admin.agent
          .post(`${home}/bills`)
          .set(headers)
          .send({
            name: 'Agua de prueba',
            amount: '3200',
            due: '2026-01-31',
            recurrence: 1,
          })
          .expect(201)
      ).body.id;
      const pay = () =>
        admin.agent
          .post(`${home}/bills/${bill}/pay`)
          .set(headers)
          .send({ day: '2026-01-31', method: 'Prueba' });
      expect(
        (await Promise.all([pay(), pay()])).map(({ status }) => status).sort(),
      ).toEqual([204, 409]);
      await admin.agent
        .post(`${home}/bills/${bill}/reverse`)
        .set(headers)
        .send({ keepNext: false })
        .expect(200, { next: 'kept' });
      await pay().expect(204);
      expect(
        await db.query(
          'SELECT count(*)::int AS active FROM home.movements WHERE bill_id=$1 AND deleted_at IS NULL',
          [bill],
        ),
      ).toEqual([{ active: 1 }]);
      expect(
        await db.query(
          'SELECT due::text FROM home.bills WHERE generated_from=$1 AND deleted_at IS NULL',
          [bill],
        ),
      ).toEqual([{ due: '2026-02-28' }]);
      const createHome = async (
        group: string,
        data: Record<string, unknown>,
      ): Promise<string> =>
        (
          await admin.agent
            .post(`${home}/${group}`)
            .set(headers)
            .send(data)
            .expect(201)
        ).body.id;
      const day = '2026-01-30';
      const recipeValidation = await admin.agent
        .post(`${home}/recipes`)
        .set(headers)
        .send({ name: '', servings: 0 })
        .expect(400);
      expect(recipeValidation.body.error.issues).toEqual(
        expect.arrayContaining([
          { path: ['name'], message: 'Completa este campo.' },
          { path: ['servings'], message: 'El mínimo permitido es 1.' },
        ]),
      );
      const recipeForShopping = await createHome('recipes', {
        name: 'Receta con dos medidas',
        servings: 2,
        ingredients: [
          { name: 'Arroz', quantity: '0.5', unit: 'kg', category: 'Despensa' },
          {
            name: 'arroz',
            quantity: '750',
            unit: 'gramos',
            category: 'Despensa',
          },
          { name: 'Arroz', quantity: '100', unit: 'ml', category: 'Despensa' },
        ],
      });
      await createHome('meals', {
        day,
        title: 'Raciones para la compra',
        slot: 'lunch',
        recipe_id: recipeForShopping,
        servings: 4,
      });
      const generated = await createHome('shopping_lists', {
        name: 'Medidas compatibles',
      });
      const mealShopping = await admin.agent
        .post(`${home}/meals/shopping`)
        .set(headers)
        .send({ start: day, end: day })
        .expect(200);
      await admin.agent
        .post(`${home}/shopping_lists/${generated}/from-meals`)
        .set(headers)
        .send({ start: day, end: day, items: mealShopping.body.items })
        .expect(200, { added: 2, updated: 0, skipped: 0 });
      expect(
        await db.query(
          'SELECT quantity::text,unit FROM home.shopping_items WHERE list_id=$1 ORDER BY unit',
          [generated],
        ),
      ).toEqual([
        { quantity: '2500.000', unit: 'g' },
        { quantity: '200.000', unit: 'ml' },
      ]);
      const recipe = { name: 'Arroz de prueba', servings: 2 };
      await admin.agent
        .post(`${home}/recipes`)
        .set(headers)
        .send({ ...recipe, image: 'aW1hZ2Vu' })
        .expect(400);
      const recipeId = await createHome('recipes', {
        ...recipe,
        image: jpeg.toString('base64'),
      });
      const recipeImage = `${home}/recipes/${recipeId}/image`;
      await request(app).get(recipeImage).expect(401);
      await member.agent.get(recipeImage).expect(403);
      const servedPhoto = await admin.agent
        .get(recipeImage)
        .expect('Content-Type', /image\/jpeg/)
        .expect(200);
      expect(servedPhoto.body).toEqual(jpeg);
      await admin.agent
        .patch(`${home}/recipes/${recipeId}`)
        .set(headers)
        .send({ ...recipe, name: 'Arroz editado' })
        .expect(204);
      expect((await admin.agent.get(recipeImage).expect(200)).body).toEqual(
        jpeg,
      );
      await createHome('meals', {
        day: '2026-01-19',
        slot: 'dinner',
        recipe_id: recipeId,
        title: 'Arroz para cenar',
        servings: 2,
      });
      const recipeDashboard = await admin.agent
        .get(home)
        .query({ view: 'start', today: '2026-01-19' })
        .expect(200);
      expect(recipeDashboard.body.data.recipes).toEqual([
        expect.objectContaining({ id: recipeId, has_image: true }),
      ]);
      const selectedDashboard = await admin.agent
        .get(home)
        .query({
          view: 'start',
          today: '2026-01-19',
          country: 'CO',
          currency: 'EUR',
        })
        .expect(200);
      expect(selectedDashboard.body.data.meals).toEqual(
        recipeDashboard.body.data.meals,
      );
      expect(selectedDashboard.body.data.recipes).toEqual(
        recipeDashboard.body.data.recipes,
      );
      expect(selectedDashboard.body.data.bills).toEqual(
        recipeDashboard.body.data.bills,
      );
      const cop = { currency: 'COP', country: 'CO' };
      const eur = { currency: 'EUR', country: 'ES' };
      const colombia = await createHome('accounts', {
        ...cop,
        name: 'Banco Colombia',
        account_kind: 'bank',
        opening_balance: '100000',
      });
      const cash = await createHome('accounts', {
        ...cop,
        name: 'Efectivo Colombia',
        account_kind: 'cash',
        opening_balance: '0',
      });
      const spain = await createHome('accounts', {
        ...eur,
        name: 'Banco España',
        account_kind: 'bank',
        opening_balance: '10000',
      });
      const category = await createHome('categories', { name: 'Vivienda' });
      const duplicateName = await admin.agent
        .patch(
          `${home}/categories/${await createHome('categories', { name: 'Ocio' })}`,
        )
        .set(headers)
        .send({ name: 'vivienda' })
        .expect(409);
      expect(duplicateName.body.error.message).toBe(
        'Ya existe un registro equivalente.',
      );
      const month = '2026-01-01';
      for (const [context, account] of [
        [cop, colombia],
        [eur, spain],
      ] as const) {
        await createHome('movements', {
          ...context,
          account_id: account,
          day,
          kind: 'income',
          amount: '1000',
          description: 'Ingreso de prueba',
        });
        await createHome('movements', {
          ...context,
          account_id: account,
          day,
          kind: 'expense',
          amount: '200',
          category_id: category,
          description: 'Gasto de prueba',
        });
        await createHome('budgets', {
          ...context,
          month,
          category_id: category,
          amount: '500',
        });
        await createHome('goals', {
          ...context,
          name: 'Ahorro',
          target: '10000',
          status: 'active',
        });
      }
      await admin.agent
        .patch(`${home}/settings`)
        .set(headers)
        .send({ currency: 'EUR' })
        .expect(204);
      const euroBill = await createHome('bills', {
        name: 'Internet España',
        amount: '300',
        due: day,
      });
      await admin.agent
        .post(`${home}/bills/${euroBill}/pay`)
        .set(headers)
        .send({ day, account_id: spain })
        .expect(204);
      const localTransfer = await createHome('transfers', {
        id: randomUUID(),
        source_id: colombia,
        destination_id: cash,
        day,
        source_amount: '100',
        destination_amount: '100',
      });
      const exchange = {
        id: randomUUID(),
        source_id: colombia,
        destination_id: spain,
        day,
        source_amount: '40000',
        destination_amount: '10',
        rate: '0.00025',
        rate_day: day,
        fee: '300',
      };
      await admin.agent
        .post(`${home}/transfers`)
        .set(headers)
        .send({ ...exchange, destination_amount: '11' })
        .expect(409);
      await createHome('transfers', exchange);
      await admin.agent
        .post(`${home}/transfers`)
        .set(headers)
        .send(exchange)
        .expect(409);
      const debt = await createHome('debts', {
        ...eur,
        name: 'Préstamo de prueba',
        creditor: 'Acreedor de prueba',
        principal: '2000',
        installment: '600',
        due: day,
      });
      const payment = {
        id: randomUUID(),
        account_id: spain,
        day,
        principal: '500',
        interest: '10',
        fee: '5',
      };
      const payDebt = () =>
        admin.agent
          .post(`${home}/debts/${debt}/payments`)
          .set(headers)
          .send(payment);
      expect(
        (await Promise.all([payDebt(), payDebt()]))
          .map(({ status }) => status)
          .sort(),
      ).toEqual([201, 409]);
      const replacement = { ...payment, id: randomUUID(), principal: '600' };
      await admin.agent
        .post(`${home}/debts/${debt}/payments/${payment.id}/correct`)
        .set(headers)
        .send({ ...replacement, principal: '3000' })
        .expect(409);
      await admin.agent
        .post(`${home}/debts/${debt}/payments/${payment.id}/correct`)
        .set(headers)
        .send(replacement)
        .expect(201);
      const getHome = async (group: string, extra = {}) =>
        (
          await admin.agent
            .get(home)
            .query({ group, ...extra })
            .expect(200)
        ).body.data[group];
      expect(await getHome('accounts')).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: colombia, balance: '60400' }),
          expect.objectContaining({ id: cash, balance: '100' }),
          expect.objectContaining({ id: spain, balance: '9895' }),
        ]),
      );
      expect(await getHome('debts')).toMatchObject([
        { id: debt, remaining: '1400' },
      ]);
      const report = (
        await admin.agent.get(home).query({ view: 'money', month }).expect(200)
      ).body;
      expect(
        report.summary.filter(
          (row: { month: string }) => row.month === '2026-01',
        ),
      ).toEqual([
        { month: '2026-01', currency: 'COP', income: '1000', expenses: '3700' },
        { month: '2026-01', currency: 'EUR', income: '1000', expenses: '515' },
      ]);
      const dashboard = async (period: string, filters = {}) =>
        (
          await admin.agent
            .get(home)
            .query({ view: 'start', month: period, ...filters })
            .expect(200)
        ).body;
      expect((await dashboard(month)).balances).toEqual([
        { currency: 'COP', amount: '57300' },
        { currency: 'EUR', amount: '9895' },
      ]);
      const splitMovement = await createHome('movements', {
        currency: 'EUR',
        country: 'CO',
        day: '2026-01-30',
        kind: 'income',
        amount: '58',
        description: 'Ingreso en euros y Colombia',
      });
      const split = await dashboard(month, { currency: 'EUR' });
      expect(split.balances).toEqual([{ currency: 'EUR', amount: '9953' }]);
      expect(split.balancesByCountry).toEqual([
        { country: 'CO', currency: 'EUR', amount: '58' },
        { country: 'ES', currency: 'EUR', amount: '9895' },
      ]);
      expect(split.summaryByCountry).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            country: 'CO',
            currency: 'EUR',
            income: '58',
            expenses: '0',
          }),
          expect.objectContaining({
            country: 'ES',
            currency: 'EUR',
            income: '1000',
            expenses: '515',
          }),
        ]),
      );
      await admin.agent
        .delete(`${home}/movements/${splitMovement}`)
        .set(headers)
        .expect(204);
      expect(
        await getHome('bills', {
          country: 'ES',
          month,
          view: 'bills',
          billState: 'paid',
        }),
      ).toMatchObject([{ id: euroBill, currency: 'EUR', country: 'ES' }]);
      expect(
        (
          await admin.agent
            .get(`${home}/ledger.csv`)
            .query({ month })
            .expect(200)
        ).text,
      ).toContain('0.00025');
      await admin.agent
        .post(`${home}/debts/${debt}/payments/${replacement.id}/reverse`)
        .set(headers)
        .send({})
        .expect(204);
      expect(await getHome('debts')).toMatchObject([
        { id: debt, remaining: '2000' },
      ]);
      const future = await createHome('movements', {
        ...eur,
        day: '2027-02-01',
        kind: 'income',
        amount: '550',
        description: 'Nómina posterior al periodo',
      });
      for (const period of ['2026-12-01', '2027-01-01']) {
        const result = await dashboard(period);
        expect(result.balances).toEqual([
          { currency: 'COP', amount: '57300' },
          { currency: 'EUR', amount: '10510' },
        ]);
        expect(result.summary.at(-1)).toMatchObject({
          income: '0',
          expenses: '0',
        });
      }
      expect(
        (await dashboard('2027-01-01', { country: 'ES' })).balances,
      ).toEqual([{ currency: 'EUR', amount: '10510' }]);
      expect(
        (await dashboard('2027-02-01', { currency: 'EUR' })).balances,
      ).toEqual([{ currency: 'EUR', amount: '11060' }]);
      await admin.agent
        .delete(`${home}/movements/${future}`)
        .set(headers)
        .expect(204);
      expect(
        (await dashboard('2027-02-01', { currency: 'EUR' })).balances,
      ).toEqual([{ currency: 'EUR', amount: '10510' }]);
      expect(await getHome('debt_payments', { debt })).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: payment.id, reversed: true }),
          expect.objectContaining({
            id: replacement.id,
            reversed: true,
            replaces_id: payment.id,
          }),
        ]),
      );
      await admin.agent
        .patch(`${prefix}/auth/applications/accounts/${member.id}`)
        .set(headers)
        .send({ application: 'documents', enabled: true })
        .expect(204);
      for (const months of [2, 3, 4, 6, 12]) {
        const original = (
          await admin.agent
            .post(`${home}/bills`)
            .set(headers)
            .send({
              name: `Prueba periódica ${months}`,
              amount: '550',
              amount_type: 'fixed',
              expected_amount: '550',
              due: '2026-12-31',
              recurrence: months,
            })
            .expect(201)
        ).body.id;
        let current = original;
        for (const targetDate of months === 2
          ? ['2027-02-28', '2027-04-30', '2027-06-30', '2027-08-31']
          : [
              (
                {
                  3: '2027-03-31',
                  4: '2027-04-30',
                  6: '2027-06-30',
                  12: '2027-12-31',
                } as Record<number, string>
              )[months],
            ]) {
          if (current !== original) {
            const [instance] = await db.query(
              'SELECT name, due::text AS due,recurrence FROM home.bills WHERE id=$1',
              [current],
            );
            await admin.agent
              .patch(`${home}/bills/${current}`)
              .set(headers)
              .send({
                name: instance.name,
                due: instance.due,
                amount: '550',
                received: instance.due,
                recurrence: months,
              })
              .expect(204);
          }
          await admin.agent
            .post(`${home}/bills/${current}/pay`)
            .set(headers)
            .send({ day: '2026-12-31', method: 'Prueba' })
            .expect(204);
          const generated = await db.query(
            'SELECT id,due::text AS due,repeat_day,paid,amount::text AS amount,expected_amount::text AS expected_amount FROM home.bills WHERE generated_from=$1 AND deleted_at IS NULL',
            [current],
          );
          expect(generated).toMatchObject([
            {
              due: targetDate,
              repeat_day: 31,
              paid: null,
              amount: null,
              expected_amount: '550',
            },
          ]);
          current = generated[0].id;
        }
      }
      const planned = await createHome('bills', {
        name: 'Gas de prueba',
        due: '2028-01-31',
        recurrence: 1,
        expected_amount: '3200',
        reminder_days: 4,
      });
      const billPath = `${home}/bills/${planned}`;
      const history = async () =>
        (await admin.agent.get(`${billPath}/history`).expect(200)).body;
      const series = await history();
      expect(
        series.filter((row: { due: string }) => row.due === '2028-02-29'),
      ).toMatchObject([
        { amount: null, expected_amount: '3200', paid: null, received: null },
      ]);
      expect(series).toHaveLength(13);
      await admin.agent
        .get(home)
        .query({ view: 'bills', month: '2028-02-01', billState: 'scheduled' })
        .expect(200);
      expect(await history()).toEqual(series);
      await admin.agent
        .post(`${billPath}/pay`)
        .set(headers)
        .send({ day: '2028-01-31' })
        .expect(409);
      const schedule = {
        name: 'Gas natural',
        provider: 'Proveedor de prueba',
        category_id: null,
        country: 'ES',
        currency: 'EUR',
        anchor: '2028-02-29',
        type: 'fixed',
        frequency: 2,
        estimate: '4100',
        reminder: 3,
        notes: 'Revisión',
      };
      const scheduleChange = (state: string) =>
        admin.agent
          .post(`${billPath}/schedule`)
          .set(headers)
          .send({ ...schedule, state });
      await scheduleChange('paused').expect(204);
      expect(
        (await history()).filter(
          (row: { due: string }) => row.due > '2028-01-31',
        ),
      ).toHaveLength(0);
      await scheduleChange('active').expect(204);
      const periods = await history();
      expect(
        periods.find((row: { due: string }) => row.due === '2028-02-29'),
      ).toMatchObject({
        amount: null,
        expected_amount: '4100',
        amount_type: 'fixed',
      });
      await admin.agent
        .post(`${billPath}/cancel`)
        .set(headers)
        .send({})
        .expect(204);
      await scheduleChange('ended').expect(204);
      expect(
        (await history()).find((row: { id: string }) => row.id === planned),
      ).toMatchObject({ cancelled: true });
      const rootId: string = (
        await admin.agent
          .post(`${documents}/folders`)
          .set(headers)
          .send({ name: 'Familia' })
          .expect(201)
      ).body.id;
      const photosId: string = (
        await admin.agent
          .post(`${prefix}/albums/folders`)
          .set(headers)
          .send({ name: 'Familia' })
          .expect(201)
      ).body.id;
      const setAccess = (level: 'view' | 'organize' | null) =>
        admin.agent
          .patch(`${prefix}/family/accounts/${member.id}/access`)
          .set(headers)
          .send({
            changes: [
              { id: rootId, level },
              { id: photosId, level },
            ],
            confirm: true,
          })
          .expect(204);
      await setAccess('view');
      const folderId: string = (
        await admin.agent
          .post(`${documents}/folders`)
          .set(headers)
          .send({ name: 'Facturas', parentId: rootId })
          .expect(201)
      ).body.id;
      await member.agent
        .post(`${documents}/folders`)
        .set(headers)
        .send({ name: 'Intento', parentId: folderId })
        .expect(403);
      await admin.agent
        .patch(`${documents}/folders/${rootId}`)
        .set(headers)
        .send({ parentId: folderId })
        .expect(409);
      expect(
        (await member.agent.get(`${documents}/folders`).expect(200)).body.map(
          (folder: { id: string }) => folder.id,
        ),
      ).toEqual([folderId, rootId]);
      const bytes = Buffer.from('Ejemplo sintético con electricidad.');
      const uploadId = randomUUID();
      const upload = (
        agent: typeof admin.agent,
        name: string,
        value: Buffer,
        id = randomUUID(),
        folder = folderId,
      ) =>
        agent
          .post(`${documents}/upload?folder=${folder}`)
          .set(headers)
          .set('Content-Type', 'application/octet-stream')
          .set('X-Photos-Filename', name)
          .set('X-Photos-Upload-Id', id)
          .send(value);
      await upload(admin.agent, 'factura.pdf', bytes).expect(422);
      await upload(
        admin.agent,
        'factura.txt',
        bytes,
        randomUUID(),
        photosId,
      ).expect(404);
      const document: string = (
        await upload(admin.agent, 'factura.txt', bytes, uploadId).expect(201)
      ).body.id;
      expect(
        (await upload(admin.agent, 'factura.txt', bytes, uploadId).expect(201))
          .body.id,
      ).toBe(document);
      const recurrentBill = await createHome('bills', {
        name: 'Electricidad recurrente',
        category_id: category,
        country: 'ES',
        currency: 'EUR',
        due: '2028-01-31',
        recurrence: 1,
        amount_type: 'variable',
        expected_amount: '4500',
      });
      const recurrentPath = `${home}/bills/${recurrentBill}`;
      const recurrentHistory = async () =>
        (await admin.agent.get(`${recurrentPath}/history`).expect(200)).body;
      const firstPeriod = (await recurrentHistory()).find(
        (row: { due: string }) => row.due === '2028-02-29',
      );
      expect(firstPeriod).toMatchObject({
        amount: null,
        expected_amount: '4500',
        received: null,
      });
      expect(
        (await recurrentHistory()).some(
          (row: { due: string }) => row.due === '2028-03-31',
        ),
      ).toBe(true);
      const receivedBill = {
        name: 'Electricidad recurrente',
        category_id: category,
        provider: 'Proveedor de prueba',
        amount: null,
        expected_amount: '4500',
        amount_type: 'variable',
        reminder_days: null,
        received: '2028-02-10',
        period: '2028-02',
        issued: '2028-02-09',
        due: '2028-02-29',
        notes: '',
        document_id: document,
        country: 'ES',
        currency: 'EUR',
        recurrence: 1,
      };
      await admin.agent
        .patch(`${home}/bills/${firstPeriod.id}`)
        .set(headers)
        .send(receivedBill)
        .expect(204);
      expect(
        (await recurrentHistory()).find(
          (row: { id: string }) => row.id === firstPeriod.id,
        ),
      ).toMatchObject({
        amount: null,
        received: '2028-02-10',
        document_id: document,
      });
      expect(
        await db.query(
          'SELECT count(*)::int AS total FROM home.movements WHERE bill_id=$1 AND deleted_at IS NULL',
          [firstPeriod.id],
        ),
      ).toEqual([{ total: 0 }]);
      await admin.agent
        .patch(`${home}/bills/${firstPeriod.id}`)
        .set(headers)
        .send({ ...receivedBill, amount: '2200' })
        .expect(204);
      const payRecurrentBill = () =>
        admin.agent
          .post(`${home}/bills/${firstPeriod.id}/pay`)
          .set(headers)
          .send({
            day: '2028-02-25',
            method: 'Transferencia',
            account_id: spain,
          });
      await payRecurrentBill().expect(204);
      await payRecurrentBill().expect(409);
      expect(
        await db.query(
          'SELECT count(*)::int AS total FROM home.movements WHERE bill_id=$1 AND deleted_at IS NULL',
          [firstPeriod.id],
        ),
      ).toEqual([{ total: 1 }]);
      expect(
        (await recurrentHistory()).find(
          (row: { id: string }) => row.id === firstPeriod.id,
        ),
      ).toMatchObject({
        paid: '2028-02-25',
        document_id: document,
        payment: { amount: '2200', account: 'Banco España' },
      });
      await upload(
        admin.agent,
        'factura.txt',
        Buffer.from('Otro contenido'),
        uploadId,
      ).expect(409);
      const second: string = (
        await upload(
          admin.agent,
          'factura.txt',
          Buffer.from('Otro contenido'),
        ).expect(201)
      ).body.id;
      const restrictedFolder = (
        await admin.agent
          .post(`${documents}/folders`)
          .set(headers)
          .send({ name: 'Solo administración' })
          .expect(201)
      ).body.id;
      const outside = (
        await upload(
          admin.agent,
          'externo.txt',
          bytes,
          randomUUID(),
          restrictedFolder,
        ).expect(201)
      ).body.id;
      await member.agent.get(`${documents}/${outside}`).expect(404);
      const links = `${documents}/${document}/links`;
      const reverse = `${documents}/${second}/links`;
      const add = {
        action: 'add',
        target: second,
        kind: 'annex',
        note: 'Ejemplo de prueba',
      };
      await admin.agent
        .post(links)
        .set(headers)
        .send({ ...add, target: document })
        .expect(422);
      await admin.agent.post(links).set(headers).send(add).expect(204);
      await admin.agent
        .post(links)
        .set(headers)
        .send({ ...add, target: outside })
        .expect(204);

      await admin.agent
        .post(reverse)
        .set(headers)
        .send({ ...add, target: document })
        .expect(409);
      expect((await admin.agent.get(reverse).expect(200)).body).toMatchObject([
        { id: document, note: add.note },
      ]);
      await admin.agent
        .post(reverse)
        .set(headers)
        .send({ ...add, target: document, action: 'edit', note: 'Revisado' })
        .expect(204);
      expect((await member.agent.get(links).expect(200)).body).toHaveLength(1);
      expect((await member.agent.get(links).expect(200)).body).toMatchObject([
        { id: second, note: 'Revisado', editable: false },
      ]);
      await member.agent
        .post(links)
        .set(headers)
        .send({ action: 'remove', target: second })
        .expect(403);
      await admin.agent
        .post(links)
        .set(headers)
        .send({ action: 'remove', target: second })
        .expect(204);
      expect((await admin.agent.get(reverse).expect(200)).body).toEqual([]);
      await admin.agent.get(reverse.slice(0, -6)).expect(200);

      await admin.agent
        .patch(`${prefix}/auth/applications/accounts/${member.id}`)
        .set(headers)
        .send({ application: 'home', enabled: true })
        .expect(204);
      await member.agent.get(home).expect(200);
      await setAccess(null);
      const relatedMovement = {
        amount: '2200',
        kind: 'expense',
        day: '2026-01-31',
        description: 'Factura documental',
        document_id: document,
      };
      await member.agent
        .post(`${home}/movements`)
        .set(headers)
        .send(relatedMovement)
        .expect(404);
      const { id: movement } = (
        await admin.agent
          .post(`${home}/movements`)
          .set(headers)
          .send(relatedMovement)
          .expect(201)
      ).body;
      const related = async (agent: typeof admin.agent) =>
        (
          await agent
            .get(home)
            .query({ view: 'money', month: '2026-01-01' })
            .expect(200)
        ).body.data.movements.find((row: { id: string }) => row.id === movement)
          ?.document_id;
      expect(await related(admin.agent)).toBe(document);
      const paidBill = (
        await admin.agent
          .post(`${home}/bills`)
          .set(headers)
          .send({ name: 'Luz con recibo', amount: '4850', due: '2026-01-20' })
          .expect(201)
      ).body.id;
      await admin.agent
        .post(`${home}/bills/${paidBill}/pay`)
        .set(headers)
        .send({ day: '2026-01-20', method: 'Prueba' })
        .expect(204);
      const billRow = () =>
        db.query(
          'SELECT amount::text,paid::text,document_id FROM home.bills WHERE id=$1',
          [paidBill],
        );
      const [beforeReceipt] = await billRow();
      await member.agent
        .put(`${home}/bills/${paidBill}/document`)
        .set(headers)
        .send({ document_id: document })
        .expect(404);
      await admin.agent
        .put(`${home}/bills/${paidBill}/document`)
        .set(headers)
        .send({ document_id: document, amount: '1' })
        .expect(400);
      await admin.agent
        .put(`${home}/bills/${paidBill}/document`)
        .set(headers)
        .send({ document_id: document })
        .expect(204);
      expect(await billRow()).toEqual([
        { ...beforeReceipt, document_id: document },
      ]);
      await admin.agent
        .patch(`${home}/bills/${paidBill}`)
        .set(headers)
        .send({ name: 'Luz con recibo', amount: '1', due: '2026-01-20' })
        .expect(409);
      await admin.agent
        .put(`${home}/bills/${paidBill}/document`)
        .set(headers)
        .send({ document_id: null })
        .expect(204);
      expect(await billRow()).toEqual([beforeReceipt]);
      expect(await related(member.agent)).toBeNull();
      await member.agent.get(links).expect(404);
      await admin.agent
        .post(links)
        .set(headers)
        .send({ action: 'remove', target: outside })
        .expect(204);
      await setAccess('view');
      expect(await related(member.agent)).toBe(document);
      expect(second).not.toBe(document);
      const duplicate: string = (
        await upload(admin.agent, 'copia.txt', bytes).expect(201)
      ).body.id;
      expect(duplicate).not.toBe(document);
      const inventory = (
        await admin.agent.get(`${prefix}/media/storage`).expect(200)
      ).body;
      expect(inventory.documents).toEqual({
        count: 2,
        bytes: bytes.length + Buffer.byteLength('Otro contenido'),
      });
      expect(inventory.inventory.registered).toEqual(inventory.documents);
      expect(inventory.inventory.recipeImages).toEqual({
        count: 1,
        bytes: jpeg.toString('base64').length,
      });
      await member.agent.get(`${prefix}/media/storage`).expect(403);
      expect(
        await db.query(
          'SELECT count(*)::int AS count FROM public.media_objects',
        ),
      ).toEqual([{ count: 2 }]);
      await admin.agent
        .post(`${prefix}/media/upload`)
        .set(headers)
        .set('X-Photos-Filename', 'compartida.jpg')
        .set('X-Photos-Upload-Id', randomUUID())
        .type('application/octet-stream')
        .send(jpeg)
        .expect(201);
      await upload(admin.agent, 'compartida.jpg', jpeg).expect(201);
      const sharedInventory = (
        await admin.agent.get(`${prefix}/media/storage`).expect(200)
      ).body.inventory;
      expect(sharedInventory.shared).toEqual({ count: 1, bytes: jpeg.length });
      expect(sharedInventory.photos).toEqual({ count: 0, bytes: 0 });
      expect(sharedInventory.registered).toEqual({
        count: 3,
        bytes: inventory.documents.bytes + jpeg.length,
      });
      const download = (agent: typeof admin.agent, id: string) =>
        agent.get(`${documents}/${id}/original`);
      const response = await download(member.agent, document)
        .expect(200)
        .expect('Cache-Control', 'private, no-store');
      expect(createHash('sha256').update(response.body).digest('hex')).toBe(
        createHash('sha256').update(bytes).digest('hex'),
      );
      await member.agent
        .patch(`${documents}/${document}`)
        .set(headers)
        .send({ name: 'Cambio.txt' })
        .expect(403);
      await setAccess('organize');
      const pending: string = (
        await upload(member.agent, 'solicitud.txt', bytes).expect(202)
      ).body.id;
      await download(member.agent, pending).expect(404);
      await download(admin.agent, pending).expect(200);
      await member.agent
        .patch(`${documents}/${pending}`)
        .set(headers)
        .send({ action: 'archive' })
        .expect(403);
      await admin.agent
        .patch(`${documents}/${pending}`)
        .set(headers)
        .send({ action: 'approve' })
        .expect(204);
      await download(member.agent, pending).expect(200);
      const spool = join(root, 'test-spool');
      await mkdir(spool);
      await processDocuments(restricted, storage, spool);
      const [job] = await db.query(
        'SELECT ticket FROM public.document_processing WHERE document_id=$1',
        [document],
      );
      expect(await readFile(join(spool, job.ticket, 'source'))).toEqual(bytes);
      await writeFile(
        join(spool, job.ticket, 'result.json'),
        JSON.stringify({
          status: 'ready',
          pageCount: null,
          content: 'palabra singular electricidad',
        }),
      );
      await processDocuments(restricted, storage, spool);
      expect(
        (await member.agent.get(`${documents}?q=electricidad`).expect(200)).body
          .items,
      ).toMatchObject([
        { id: document, snippet: expect.stringContaining('[electricidad]') },
      ]);
      const { contextId } = (
        await admin.agent.get(`${prefix}/family`).expect(200)
      ).body;
      await admin.agent
        .patch(`${prefix}/auth/applications/accounts/${member.id}`)
        .set({ ...headers, 'X-Photos-Context': contextId })
        .send({ application: 'home', enabled: true })
        .expect(204);
      await admin.agent
        .patch(`${prefix}/family/mode`)
        .set({ ...headers, 'X-Photos-Context': contextId })
        .send({ admin: false, userId: member.id })
        .expect(204);
      await admin.agent
        .patch(`${documents}/${document}`)
        .set({ ...headers, 'X-Photos-Context': contextId })
        .send({ name: 'Contexto anterior' })
        .expect(409);
      const represented = (
        await admin.agent.get(`${prefix}/family`).expect(200)
      ).body.contextId;
      const representedPayment = {
        ...payment,
        id: randomUUID(),
        principal: '100',
      };
      await admin.agent
        .post(`${home}/debts/${debt}/payments`)
        .set({ ...headers, 'X-Photos-Context': contextId })
        .send(representedPayment)
        .expect(409);
      await admin.agent
        .post(`${home}/debts/${debt}/payments`)
        .set({ ...headers, 'X-Photos-Context': represented })
        .send(representedPayment)
        .expect(201);
      expect(
        (
          await member.agent
            .get(home)
            .query({ group: 'debt_payments', debt })
            .expect(200)
        ).body.data.debt_payments,
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: representedPayment.id,
            actor_id: admin.id,
            effective_id: member.id,
          }),
        ]),
      );
      await admin.agent
        .patch(`${documents}/${document}`)
        .set({ ...headers, 'X-Photos-Context': represented })
        .send({
          favorite: true,
          name: 'Factura de energía',
          tags: ['vivienda'],
        })
        .expect(204);
      expect(
        (await member.agent.get(`${documents}?view=favorites`).expect(200)).body
          .items,
      ).toMatchObject([
        {
          id: document,
          name: 'Factura de energía',
          tags: ['vivienda'],
          favorite: true,
        },
      ]);
      // Regression: unused bound parameters made these views fail with a 500.
      for (const path of [
        '?view=favorites&order=date&criterion=document',
        '?view=favorites&order=date&criterion=added&timeZone=Europe/Madrid',
        '/periods?view=favorites&criterion=document',
        '?view=expiring',
        '?view=recent',
      ])
        await member.agent.get(`${documents}${path}`).expect(200);
      // Regression: deleting a main document violated documents_annex_kind.
      const unlink = db.createQueryRunner();
      await unlink.startTransaction();
      try {
        const [parent, annex] = [randomUUID(), randomUUID()];
        const copy = `INSERT INTO public.documents(id,owner_id,sha256,folder_id,submitted_by,upload_id,
          original_name,mime,name,state,annex_of,annex_kind,annex_label,annex_position)
          SELECT $1,owner_id,sha256,folder_id,submitted_by,$2,original_name,mime,name,state,
          $3::uuid,$4::text,$5::text,$6::integer FROM public.documents WHERE id=$7`;
        await unlink.query(copy, [
          parent,
          randomUUID(),
          null,
          null,
          null,
          null,
          document,
        ]);
        await unlink.query(copy, [
          annex,
          randomUUID(),
          parent,
          'payment_receipt',
          'Justificante',
          0,
          document,
        ]);
        await unlink.query('DELETE FROM public.documents WHERE id=$1', [
          parent,
        ]);
        expect(
          await unlink.query(
            'SELECT annex_of,annex_kind,annex_label,annex_position FROM public.documents WHERE id=$1',
            [annex],
          ),
        ).toEqual([
          {
            annex_of: null,
            annex_kind: null,
            annex_label: null,
            annex_position: null,
          },
        ]);
      } finally {
        await unlink.rollbackTransaction();
        await unlink.release();
      }
      expect(
        (await member.agent.get(`${documents}/${document}/history`).expect(200))
          .body,
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            action: 'edited',
            actor: 'Administración',
            effective: 'Miembro',
          }),
        ]),
      );
      await admin.agent
        .patch(`${prefix}/family/mode`)
        .set({ ...headers, 'X-Photos-Context': represented })
        .send({ admin: true })
        .expect(204);
      await admin.agent
        .patch(`${documents}/batch`)
        .set(headers)
        .send({ ids: [document, second], changes: { action: 'trash' } })
        .expect(204);
      await download(member.agent, document).expect(404);
      await download(member.agent, duplicate).expect(200);
      await admin.agent
        .patch(`${documents}/${document}`)
        .set(headers)
        .send({ action: 'restore' })
        .expect(204);
      await setAccess(null);
      await download(member.agent, document).expect(404);
      await member.agent.get(`${documents}/${document}/pages/1`).expect(404);
      expect(
        (await member.agent.get(`${documents}?q=electricidad`).expect(200)).body
          .items,
      ).toEqual([]);
      await download(admin.agent, document).expect(200);
      const branch = `${documents}/folders/${rootId}`;
      const impact = (await admin.agent.get(`${branch}/impact`).expect(200))
        .body;
      expect(impact.folders).toBe(1);
      expect(impact.documents).toBeGreaterThan(0);
      await admin.agent
        .post(`${branch}/retire`)
        .set(headers)
        .send({ ...impact, documents: impact.documents - 1 })
        .expect(409);
      await admin.agent
        .post(`${branch}/retire`)
        .set(headers)
        .send(impact)
        .expect(204);
      await download(admin.agent, document).expect(404);
      await admin.agent.post(`${branch}/restore`).set(headers).expect(204);
      const recovered = await download(admin.agent, document).expect(200);
      expect(createHash('sha256').update(recovered.body).digest('hex')).toBe(
        createHash('sha256').update(bytes).digest('hex'),
      );
      const [{ id: owner }] = await db.query(
        'SELECT id FROM libraries WHERE personal_owner IS NULL',
      );
      // The batch above left the link target in the trash; links need published documents.
      await admin.agent
        .patch(`${documents}/${second}`)
        .set(headers)
        .send({ action: 'restore' })
        .expect(204);
      await admin.agent.post(links).set(headers).send(add).expect(204);
      const backup = await mkdtemp(join(tmpdir(), 'photos-ecosystem-'));
      try {
        const portable = join(backup, 'family');
        await exportLibrary(db, storage, owner, portable, admin.id);
        expect((await verifyLibraryExport(portable)).files).toBeGreaterThan(1);
        const catalog = (
          await readFile(join(portable, 'catalog.ndjson'), 'utf8')
        )
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line));
        expect(catalog).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              kind: 'home_movement',
              bill_id: bill,
              deleted_at: expect.any(String),
            }),
            expect.objectContaining({
              kind: 'home_movement',
              id: movement,
              document_id: document,
            }),
          ]),
        );
        const destination = await template.clone();
        try {
          for (const { account } of await db.query(
            'SELECT row_to_json(item) AS account FROM users item',
          )) {
            await destination.db.query(
              'INSERT INTO users SELECT * FROM json_populate_record(NULL::users, $1::json)',
              [JSON.stringify(account)],
            );
          }
          const [{ id: library }] = await destination.db.query(
            'SELECT id FROM libraries WHERE personal_owner IS NULL',
          );
          const restored = {
            ...storage,
            root: join(backup, 'volume'),
            volumeId: randomUUID(),
          };
          await mkdir(restored.root);
          await initializeVolume(restored);
          await restoreLibrary(destination.db, restored, library, portable);
          expect(
            await destination.db.query(
              'SELECT note FROM public.document_links WHERE first_id=$1 OR second_id=$1',
              [document],
            ),
          ).toEqual([{ note: add.note }]);
          expect(
            await destination.db.query(
              'SELECT image FROM home.recipe_images WHERE recipe_id=$1',
              [recipeId],
            ),
          ).toEqual([{ image: jpeg.toString('base64') }]);
          for (const table of [
            'accounts',
            'transfers',
            'debts',
            'debt_payments',
            'movements',
          ]) {
            const read = `SELECT to_jsonb(item)-'owner_id' AS row FROM home.${table} item ORDER BY id`;
            expect(await destination.db.query(read)).toEqual(
              await db.query(read),
            );
          }
          expect(
            await destination.db.query(
              'SELECT id FROM home.transfers WHERE id=$1 OR id=$2 ORDER BY id',
              [localTransfer, exchange.id],
            ),
          ).toHaveLength(2);
          expect(
            await destination.db.query(
              'SELECT kind, deleted_at IS NULL AS active FROM home.movements WHERE bill_id=$1 ORDER BY active',
              [bill],
            ),
          ).toEqual([
            { kind: 'expense', active: false },
            { kind: 'expense', active: true },
          ]);
          expect(
            await destination.db.query(
              'SELECT content FROM document_processing WHERE document_id=$1',
              [document],
            ),
          ).toEqual([{ content: 'palabra singular electricidad' }]);
        } finally {
          await destination.dispose();
        }
      } finally {
        await rm(backup, { recursive: true, force: true });
      }
    } finally {
      if (restricted.isInitialized) await restricted.destroy();
      await fixture.dispose();
      await template.dispose();
      await rm(root, { recursive: true, force: true });
    }
  },
  60_000,
);
