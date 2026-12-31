import { Baseline1760000050000 } from './baseline.js';
import { BillSchedules1760000052000 } from './bill-schedules.js';
import { RelationsAndBills1760000051000 } from './relations-and-bills.js';
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import type { Config } from '../config/env.js';
import { refreshTokens, sessions } from '../modules/auth/entities.js';
import { users } from '../modules/users/entities.js';

export function makeDataSource(
  config: Pick<Config, 'DATABASE_URL' | 'DB_POOL_MAX'>,
) {
  return new DataSource({
    type: 'postgres',
    url: config.DATABASE_URL,
    poolSize: config.DB_POOL_MAX,
    connectTimeoutMS: 5000,
    extra: { statement_timeout: 10000 },
    synchronize: false,
    migrationsRun: false,
    entities: [users, sessions, refreshTokens],
    migrations: [
      Baseline1760000050000,
      RelationsAndBills1760000051000,
      BillSchedules1760000052000,
    ],
  });
}
