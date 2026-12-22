import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Router } from 'express';
import { z } from 'zod';
import { countryCode, currencyCode } from './finance.js';

import { month } from './schemas.js';
import { type HomeServices, windowStart } from './service.js';
export function registerLedger(
  router: Router,
  { db, scope, parse }: HomeServices,
) {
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
}
