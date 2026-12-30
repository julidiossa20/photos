import type { MigrationInterface, QueryRunner } from 'typeorm';

export class HomeRecipeImages1760000036000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`
      CREATE TABLE home.recipe_images (
        owner_id uuid NOT NULL, recipe_id uuid NOT NULL,
        image text CHECK (image LIKE '/9j/%' AND length(image) <= 349528),
        PRIMARY KEY(owner_id,recipe_id),
        FOREIGN KEY(owner_id,recipe_id) REFERENCES home.recipes(owner_id,id)
      );
      DO $$ BEGIN
        IF to_regrole('photos_app') IS NOT NULL THEN
          GRANT SELECT, INSERT, UPDATE ON home.recipe_images TO photos_app;
        END IF;
      END $$;
    `);
  }

  async down(query: QueryRunner) {
    await query.query('DROP TABLE home.recipe_images');
  }
}
