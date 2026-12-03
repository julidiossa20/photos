import type { DataSource } from 'typeorm';

export async function migrateTestDatabase(db: DataSource) {
  const lock = db.createQueryRunner();
  await lock.connect();
  try {
    await lock.query('SELECT pg_advisory_lock(319427)');
    try {
      await db.runMigrations();
    } finally {
      await lock.query('SELECT pg_advisory_unlock(319427)');
    }
  } finally {
    await lock.release();
  }
}
