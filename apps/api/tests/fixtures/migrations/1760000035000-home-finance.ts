import type { MigrationInterface, QueryRunner } from 'typeorm';

export class HomeFinance1760000035000 implements MigrationInterface {
  async up(query: QueryRunner) {
    for (const table of ['movements', 'bills', 'budgets', 'goals']) {
      await query.query(`
        ALTER TABLE home.${table} ADD COLUMN currency char(3), ADD COLUMN country text;
        WITH contexts AS (
          SELECT item.id, COALESCE(settings.currency,'COP') AS currency
          FROM home.${table} item LEFT JOIN home.settings settings USING (owner_id)
        )
        UPDATE home.${table} item SET currency=contexts.currency,
          country=CASE contexts.currency WHEN 'COP' THEN 'CO' WHEN 'EUR' THEN 'ES' ELSE 'OTHER' END
        FROM contexts WHERE item.id=contexts.id;
        ALTER TABLE home.${table} ALTER COLUMN currency SET NOT NULL, ALTER COLUMN country SET NOT NULL,
          ADD CHECK (currency ~ '^[A-Z]{3}$'), ADD CHECK (country IN ('CO','ES','OTHER'));
      `);
    }
    await query.query(`
      DROP INDEX home.home_budget_category;
      CREATE UNIQUE INDEX home_budget_category ON home.budgets(owner_id,month,category_id,currency,country)
        WHERE deleted_at IS NULL;
      CREATE TABLE home.accounts (
        id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES public.libraries(id), UNIQUE(owner_id,id),
        name text NOT NULL, account_kind text NOT NULL CHECK(account_kind IN ('bank','cash','card')),
        country text NOT NULL CHECK(country IN ('CO','ES','OTHER')),
        currency char(3) NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
        opening_balance bigint NOT NULL, deleted_at timestamptz
      );
      CREATE TABLE home.transfers (
        id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES public.libraries(id), UNIQUE(owner_id,id),
        source_id uuid NOT NULL, destination_id uuid NOT NULL CHECK(source_id<>destination_id),
        day date NOT NULL, source_amount bigint NOT NULL CHECK(source_amount>0),
        destination_amount bigint NOT NULL CHECK(destination_amount>0),
        rate numeric(24,12) NOT NULL CHECK(rate>0), rate_day date NOT NULL CHECK(rate_day<=day),
        fee bigint NOT NULL CHECK(fee>=0), notes text NOT NULL,
        actor_id uuid NOT NULL, effective_id uuid NOT NULL, deleted_at timestamptz,
        FOREIGN KEY(owner_id,source_id) REFERENCES home.accounts(owner_id,id),
        FOREIGN KEY(owner_id,destination_id) REFERENCES home.accounts(owner_id,id)
      );
      CREATE TABLE home.debts (
        id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES public.libraries(id), UNIQUE(owner_id,id),
        name text NOT NULL, creditor text NOT NULL, country text NOT NULL CHECK(country IN ('CO','ES','OTHER')),
        currency char(3) NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
        principal bigint NOT NULL CHECK(principal>0), installment bigint CHECK(installment>0),
        due date, notes text NOT NULL, document_id uuid, deleted_at timestamptz
      );
      CREATE TABLE home.debt_payments (
        id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES public.libraries(id), UNIQUE(owner_id,id),
        debt_id uuid NOT NULL, account_id uuid NOT NULL, day date NOT NULL,
        principal bigint NOT NULL CHECK(principal>=0), interest bigint NOT NULL CHECK(interest>=0),
        fee bigint NOT NULL CHECK(fee>=0), CHECK(principal>0 OR interest>0 OR fee>0),
        notes text NOT NULL, actor_id uuid NOT NULL, effective_id uuid NOT NULL,
        replaces_id uuid UNIQUE, deleted_at timestamptz,
        FOREIGN KEY(owner_id,debt_id) REFERENCES home.debts(owner_id,id),
        FOREIGN KEY(owner_id,account_id) REFERENCES home.accounts(owner_id,id),
        FOREIGN KEY(owner_id,replaces_id) REFERENCES home.debt_payments(owner_id,id) DEFERRABLE INITIALLY DEFERRED
      );
      ALTER TABLE home.movements ADD COLUMN account_id uuid, ADD COLUMN debt_payment_id uuid UNIQUE,
        ADD COLUMN debt_principal bigint NOT NULL DEFAULT 0 CHECK(debt_principal BETWEEN 0 AND amount),
        ADD FOREIGN KEY(owner_id,account_id) REFERENCES home.accounts(owner_id,id),
        ADD FOREIGN KEY(owner_id,debt_payment_id) REFERENCES home.debt_payments(owner_id,id);
      CREATE INDEX home_account_movements ON home.movements(owner_id,account_id) WHERE deleted_at IS NULL;
      CREATE INDEX home_transfer_source ON home.transfers(owner_id,source_id) WHERE deleted_at IS NULL;
      CREATE INDEX home_transfer_destination ON home.transfers(owner_id,destination_id) WHERE deleted_at IS NULL;
      CREATE INDEX home_debt_payments_active ON home.debt_payments(owner_id,debt_id) WHERE deleted_at IS NULL;
      CREATE VIEW home.cashflow AS
        SELECT owner_id,id,day,kind,currency,country,amount-debt_principal AS amount,category_id
        FROM home.movements WHERE deleted_at IS NULL AND amount>debt_principal
        UNION ALL
        SELECT transfer.owner_id,transfer.id,transfer.day,'expense',account.currency,account.country,transfer.fee,NULL
        FROM home.transfers transfer JOIN home.accounts account ON account.owner_id=transfer.owner_id AND account.id=transfer.source_id
        WHERE transfer.deleted_at IS NULL AND transfer.fee>0;
      DO $$ BEGIN
        IF to_regrole('photos_app') IS NOT NULL THEN
          GRANT SELECT, INSERT, UPDATE ON home.accounts,home.transfers,home.debts,home.debt_payments TO photos_app;
          GRANT SELECT ON home.cashflow TO photos_app;
        END IF;
      END $$;
    `);
  }

  async down() {
    throw new Error(
      'Restaura una copia coordinada para revertir el esquema financiero.',
    );
  }
}
