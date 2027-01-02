import { AndroidBuilder1760000061000 } from './android-builder.js';
import { Baseline1760000050000 } from './baseline.js';
import { BillIdentity1760000053000 } from './bill-identity.js';
import { BillSchedules1760000052000 } from './bill-schedules.js';
import { DocumentAnnexUnlink1760000058000 } from './document-annex-unlink.js';
import { DocumentAnnexes1760000057000 } from './document-annexes.js';
import { DocumentExpiry1760000054000 } from './document-expiry.js';
import { DocumentOrganization1760000055000 } from './document-organization.js';
import { HomeMealMoments1760000062000 } from './home-meal-moments.js';
import { MediaProcessingRecovery1760000056000 } from './media-processing-recovery.js';
import { ReceiptLinks1760000060000 } from './receipt-links.js';
import { RelationsAndBills1760000051000 } from './relations-and-bills.js';
import { UploadSessions1760000059000 } from './upload-sessions.js';
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import type { Config } from '../config/env.js';
import { refreshTokens, sessions } from '../modules/auth/entities.js';
import { users } from '../modules/users/entities.js';

export function makeDataSource(
  config: Pick<Config, 'DATABASE_URL' | 'DB_POOL_MAX'> &
    Partial<Pick<Config, 'DB_CONNECT_TIMEOUT_MS'>>,
) {
  return new DataSource({
    type: 'postgres',
    url: config.DATABASE_URL,
    poolSize: config.DB_POOL_MAX,
    // Also bounds the wait for a free pooled connection.
    connectTimeoutMS: config.DB_CONNECT_TIMEOUT_MS ?? 5000,
    extra: { statement_timeout: 10000 },
    synchronize: false,
    migrationsRun: false,
    entities: [users, sessions, refreshTokens],
    migrations: [
      Baseline1760000050000,
      RelationsAndBills1760000051000,
      BillSchedules1760000052000,
      BillIdentity1760000053000,
      DocumentExpiry1760000054000,
      DocumentOrganization1760000055000,
      MediaProcessingRecovery1760000056000,
      DocumentAnnexes1760000057000,
      DocumentAnnexUnlink1760000058000,
      UploadSessions1760000059000,
      ReceiptLinks1760000060000,
      AndroidBuilder1760000061000,
      HomeMealMoments1760000062000,
    ],
  });
}
