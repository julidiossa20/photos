import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Meal moments for Home menus. The slot check accepts mid-morning, snack and
 * late snack, and slot_label keeps the custom name of an "other" moment. The
 * change is additive: existing meals keep their slot and title, and the new
 * column defaults to an empty label. Reverting moves the new moments to
 * "other" and drops slot_label, so custom labels are lost on down().
 */
export class HomeMealMoments1760000062000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
 ALTER TABLE home.meals
  DROP CONSTRAINT IF EXISTS meals_slot_check,
  ADD CONSTRAINT meals_slot_check CHECK (slot IN
   ('breakfast','midmorning','lunch','snack','dinner','late_snack','other')),
  ADD COLUMN slot_label text NOT NULL DEFAULT '',
  ADD CONSTRAINT meals_slot_label_length CHECK (char_length(slot_label) <= 60);
 `);
  }
  async down(runner: QueryRunner) {
    await runner.query(`
 UPDATE home.meals SET slot = 'other'
  WHERE slot IN ('midmorning','snack','late_snack');
 ALTER TABLE home.meals
  DROP CONSTRAINT IF EXISTS meals_slot_label_length,
  DROP COLUMN IF EXISTS slot_label,
  DROP CONSTRAINT IF EXISTS meals_slot_check,
  ADD CONSTRAINT meals_slot_check CHECK (slot IN ('breakfast','lunch','dinner','other'));
 `);
  }
}
