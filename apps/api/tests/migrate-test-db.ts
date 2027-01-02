import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { makeDataSource } from '../src/database/data-source.js';
import { historicalMigrations } from './fixtures/history.js';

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

export async function testDatabaseTemplate(url: string, before?: string) {
  if (new URL(url).pathname !== '/photos_test')
    throw new Error('Se requiere photos_test.');
  const control = await makeDataSource({
    DATABASE_URL: url,
    DB_POOL_MAX: 2,
  }).initialize();
  const address = (name: string) => {
    const location = new URL(url);
    location.pathname = `/${name}`;
    return location.href;
  };
  const template = `photos_template_${randomUUID().replaceAll('-', '')}`;
  await control.query(`CREATE DATABASE "${template}"`);
  const model = await makeDataSource({
    DATABASE_URL: address(template),
    DB_POOL_MAX: 2,
  }).initialize();
  try {
    if (
      before &&
      model.migrations.some((entry) => entry.constructor.name === before)
    ) {
      const until = model.migrations.findIndex(
        (entry) => entry.constructor.name === before,
      );
      model.migrations.splice(until);
    } else if (before) {
      model.migrations.splice(
        0,
        model.migrations.length,
        ...historicalMigrations.map((Migration) => new Migration()),
      );
      const last = model.migrations.findIndex(
        (migration) => migration.constructor.name === before,
      );
      if (last < 0) throw new Error(`Migración desconocida: ${before}`);
      model.migrations.splice(last);
    }
    await model.runMigrations();
  } finally {
    await model.destroy();
  }
  return {
    async clone() {
      const name = `photos_fixture_${randomUUID().replaceAll('-', '')}`;
      await control.query(`CREATE DATABASE "${name}" TEMPLATE "${template}"`);
      const url = address(name);
      const db = await makeDataSource({
        DATABASE_URL: url,
        DB_POOL_MAX: 12,
      }).initialize();
      if (
        before &&
        !db.migrations.some((entry) => entry.constructor.name === before)
      )
        db.migrations.splice(
          0,
          db.migrations.length,
          ...historicalMigrations.map((Migration) => new Migration()),
        );
      return {
        db,
        url,
        async dispose() {
          await db.destroy();
          await control.query(`DROP DATABASE "${name}"`);
        },
      };
    },
    async dispose() {
      await control.query(`DROP DATABASE "${template}"`);
      await control.destroy();
    },
  };
}
