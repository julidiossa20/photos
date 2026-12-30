import type { MigrationInterface, QueryRunner } from 'typeorm';

export class UploadLimits1760000047000 implements MigrationInterface {
  async up(query: QueryRunner) {
    await query.query(`ALTER TABLE family_registration
 ADD COLUMN media_mib integer CHECK(media_mib BETWEEN 1 AND 2048),
 ADD COLUMN document_mib integer CHECK(document_mib BETWEEN 1 AND 512),
 ADD COLUMN folder_mib integer CHECK(folder_mib BETWEEN 1 AND 16384)`);
  }
  async down(query: QueryRunner) {
    await query.query(
      'ALTER TABLE family_registration DROP COLUMN folder_mib, DROP COLUMN document_mib, DROP COLUMN media_mib',
    );
  }
}
