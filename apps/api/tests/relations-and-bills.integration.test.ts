import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { testDatabaseTemplate } from './migrate-test-db.js';

const url = process.env.TEST_DATABASE_URL;
it.skipIf(!url)(
  'actualiza la base consolidada sin modificar la factura ni sus fechas',
  async () => {
    if (!url) throw new Error('Falta la base de pruebas');
    const template = await testDatabaseTemplate(
      url,
      'RelationsAndBills1760000051000',
    );
    try {
      const fixture = await template.clone();
      try {
        const { db } = fixture;
        const owner = randomUUID(),
          id = randomUUID();
        await db.query(
          "INSERT INTO public.users(id,email,name,password_hash) VALUES($1,'sintetico@example.invalid','Ejemplo','fixture')",
          [owner],
        );
        await db.query(
          'INSERT INTO public.libraries(id,personal_owner) VALUES($1,$1) ON CONFLICT DO NOTHING',
          [owner],
        );
        await db.query(
          "INSERT INTO home.bills(id,owner_id,series_id,name,amount,due,provider,period,notes,recurrence,repeat_day,country,currency) VALUES($1,$2,$1,'Agua',500,'2028-02-29','','2028-01','Prueba',12,29,'ES','EUR')",
          [id, owner],
        );
        const read = () =>
          db.query(
            'SELECT id,owner_id,amount,name,currency,country,due,period,notes,recurrence FROM home.bills WHERE id=$1',
            [id],
          );
        const before = await read();
        expect(before).toHaveLength(1);
        expect((await db.runMigrations()).map((step) => step.name)).toEqual([
          'RelationsAndBills1760000051000',
          'BillSchedules1760000052000',
          'BillIdentity1760000053000',
          'DocumentExpiry1760000054000',
          'DocumentOrganization1760000055000',
          'MediaProcessingRecovery1760000056000',
          'DocumentAnnexes1760000057000',
          'DocumentAnnexUnlink1760000058000',
          'UploadSessions1760000059000',
          'ReceiptLinks1760000060000',
          'AndroidBuilder1760000061000',
          'HomeMealMoments1760000062000',
        ]);
        expect(await read()).toEqual(before);
        expect(await db.runMigrations()).toEqual([]);
        await expect(
          db.query('UPDATE home.bills SET recurrence=5 WHERE id=$1', [id]),
        ).rejects.toThrow();
        expect(await read()).toEqual(before);
      } finally {
        await fixture.dispose();
      }
    } finally {
      await template.dispose();
    }
  },
);
