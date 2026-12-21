import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Home1760000033000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      CREATE SCHEMA home;
      CREATE TABLE home.settings (
        owner_id uuid PRIMARY KEY REFERENCES public.libraries(id),
        currency char(3) NOT NULL DEFAULT 'COP' CHECK (currency ~ '^[A-Z]{3}$')
      );
      CREATE TABLE home.recipes (
        id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES public.libraries(id), UNIQUE(owner_id,id),
        name text NOT NULL, description text NOT NULL, servings integer NOT NULL CHECK(servings>0),
        minutes integer, category text, tags text[] NOT NULL, steps text NOT NULL, notes text NOT NULL,
        ingredients jsonb NOT NULL CHECK(jsonb_typeof(ingredients)='array'), picture_id uuid,
        favorite boolean NOT NULL, deleted_at timestamptz
      );
      CREATE TABLE home.meals (
        id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES public.libraries(id), UNIQUE(owner_id,id),
        title text NOT NULL, day date NOT NULL, slot text NOT NULL CHECK(slot IN ('breakfast','lunch','dinner','other')),
        recipe_id uuid, servings integer NOT NULL CHECK(servings>0), notes text NOT NULL, favorite boolean NOT NULL,
        deleted_at timestamptz, FOREIGN KEY(owner_id,recipe_id) REFERENCES home.recipes(owner_id,id)
      );
      CREATE INDEX home_meals_day ON home.meals(owner_id,day) WHERE deleted_at IS NULL;
      CREATE TABLE home.shopping_lists (
        id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES public.libraries(id), UNIQUE(owner_id,id),
        name text NOT NULL, deleted_at timestamptz
      );
      CREATE TABLE home.shopping_items (
        id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES public.libraries(id), UNIQUE(owner_id,id),
        list_id uuid NOT NULL, name text NOT NULL, quantity numeric(14,3), unit text NOT NULL, category text NOT NULL,
        bought boolean NOT NULL, deleted_at timestamptz,
        FOREIGN KEY(owner_id,list_id) REFERENCES home.shopping_lists(owner_id,id)
      );
      CREATE INDEX home_items_list ON home.shopping_items(owner_id,list_id) WHERE deleted_at IS NULL;
      CREATE TABLE home.categories (
        id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES public.libraries(id), UNIQUE(owner_id,id),
        name text NOT NULL, deleted_at timestamptz
      );
      CREATE UNIQUE INDEX home_categories_name ON home.categories(owner_id,lower(name)) WHERE deleted_at IS NULL;
      CREATE TABLE home.bills (
        id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES public.libraries(id), UNIQUE(owner_id,id),
        series_id uuid NOT NULL, name text NOT NULL, category_id uuid, provider text NOT NULL, amount bigint NOT NULL CHECK(amount>0),
        period text NOT NULL, issued date, due date NOT NULL, paid date, notes text NOT NULL, document_id uuid,
        recurrence integer CHECK(recurrence IN (1,3,12)), repeat_day integer CHECK(repeat_day BETWEEN 1 AND 31), deleted_at timestamptz,
        UNIQUE(owner_id,series_id,due), FOREIGN KEY(owner_id,category_id) REFERENCES home.categories(owner_id,id)
      );
      CREATE INDEX home_bills_due ON home.bills(owner_id,due) WHERE deleted_at IS NULL;
      CREATE TABLE home.movements (
        id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES public.libraries(id), UNIQUE(owner_id,id),
        kind text NOT NULL CHECK(kind IN ('income','expense')), day date NOT NULL, amount bigint NOT NULL CHECK(amount>0),
        category_id uuid, description text NOT NULL, method text NOT NULL, notes text NOT NULL, document_id uuid,
        bill_id uuid UNIQUE, actor_id uuid NOT NULL, effective_id uuid NOT NULL, deleted_at timestamptz,
        FOREIGN KEY(owner_id,category_id) REFERENCES home.categories(owner_id,id),
        FOREIGN KEY(owner_id,bill_id) REFERENCES home.bills(owner_id,id)
      );
      CREATE INDEX home_movements_day ON home.movements(owner_id,day) WHERE deleted_at IS NULL;
      CREATE TABLE home.budgets (
        id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES public.libraries(id), UNIQUE(owner_id,id),
        month date NOT NULL CHECK(extract(day from month)=1), category_id uuid NOT NULL, amount bigint NOT NULL CHECK(amount>0),
        deleted_at timestamptz, FOREIGN KEY(owner_id,category_id) REFERENCES home.categories(owner_id,id)
      );
      CREATE UNIQUE INDEX home_budget_category ON home.budgets(owner_id,month,category_id) WHERE deleted_at IS NULL;
      CREATE TABLE home.goals (
        id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES public.libraries(id), UNIQUE(owner_id,id),
        name text NOT NULL, description text NOT NULL, target bigint NOT NULL CHECK(target>0),
        icon text NOT NULL DEFAULT 'favorite' CHECK(icon IN ('favorite','calendar','folder','tag')),
        due date, status text NOT NULL CHECK(status IN ('active','complete','paused')), deleted_at timestamptz
      );
      CREATE TABLE home.contributions (
        id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES public.libraries(id), UNIQUE(owner_id,id),
        goal_id uuid NOT NULL, amount bigint NOT NULL CHECK(amount>0), day date NOT NULL, notes text NOT NULL,
        actor_id uuid NOT NULL, effective_id uuid NOT NULL, deleted_at timestamptz,
        FOREIGN KEY(owner_id,goal_id) REFERENCES home.goals(owner_id,id)
      );
      CREATE INDEX home_contributions_goal ON home.contributions(owner_id,goal_id) WHERE deleted_at IS NULL;
      CREATE TABLE home.events (
        id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES public.libraries(id), UNIQUE(owner_id,id),
        title text NOT NULL, day date NOT NULL, notes text NOT NULL, deleted_at timestamptz
      );
      CREATE TABLE home.activity (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        owner_id uuid NOT NULL REFERENCES public.libraries(id), actor_id uuid NOT NULL, effective_id uuid NOT NULL,
        entity text NOT NULL, resource_id uuid, operation text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
      );
      DO $$ BEGIN
        IF to_regrole('photos_app') IS NOT NULL THEN
          GRANT USAGE ON SCHEMA home TO photos_app;
          GRANT SELECT, INSERT, UPDATE ON home.settings,home.recipes,home.meals,home.shopping_lists,home.shopping_items,
            home.categories,home.bills,home.movements,home.budgets,home.goals,home.contributions,home.events TO photos_app;
          GRANT SELECT, INSERT ON home.activity TO photos_app;
        END IF;
      END $$;
    `);
  }

  async down() {
    throw new Error(
      'Restaura una copia coordinada para revertir el esquema doméstico.',
    );
  }
}
