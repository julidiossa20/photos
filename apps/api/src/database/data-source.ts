import { Analysis1760000049000 } from './migrations/1760000049000-analysis.js';
import { Presentations1760000048000 } from './migrations/1760000048000-presentations.js';
import { UploadLimits1760000047000 } from './migrations/1760000047000-upload-limits.js';
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import type { Config } from '../config/env.js';
import { refreshTokens, sessions } from '../modules/auth/entities.js';
import { users } from '../modules/users/entities.js';
import { Initial1760000000000 } from './migrations/1760000000000-initial.js';
import { MediaCatalog1760000001000 } from './migrations/1760000001000-media-catalog.js';
import { TakeoutImport1760000002000 } from './migrations/1760000002000-takeout-import.js';
import { MediaProcessing1760000003000 } from './migrations/1760000003000-media-processing.js';
import { MediaManagement1760000004000 } from './migrations/1760000004000-media-management.js';
import { Albums1760000005000 } from './migrations/1760000005000-albums.js';
import { MediaSearch1760000006000 } from './migrations/1760000006000-media-search.js';
import { Operations1760000007000 } from './migrations/1760000007000-operations.js';
import { AdminAudit1760000008000 } from './migrations/1760000008000-admin-audit.js';
import { FamilyAdmin1760000009000 } from './migrations/1760000009000-family-admin.js';
import { SingleAdmin1760000010000 } from './migrations/1760000010000-single-admin.js';
import { WebImport1760000011000 } from './migrations/1760000011000-web-import.js';
import { MediaTimeline1760000012000 } from './migrations/1760000012000-media-timeline.js';
import { AlbumFolders1760000013000 } from './migrations/1760000013000-album-folders.js';
import { MediaOrganization1760000014000 } from './migrations/1760000014000-media-organization.js';
import { MetadataReview1760000015000 } from './migrations/1760000015000-metadata-review.js';
import { MediaReviewQueue1760000016000 } from './migrations/1760000016000-media-review-queue.js';
import { Phase05ImportRecovery1760000017000 } from './migrations/1760000017000-phase05-import-recovery.js';
import { Phase05ImportReport1760000018000 } from './migrations/1760000018000-phase05-import-report.js';
import { PhotoGroups1760000019000 } from './migrations/1760000019000-photo-groups.js';
import { SmartAlbums1760000020000 } from './migrations/1760000020000-smart-albums.js';
import { FamilyLibrary1760000021000 } from './migrations/1760000021000-family-library.js';
import { FamilyAccess1760000022000 } from './migrations/1760000022000-family-access.js';
import { FamilyAccountPermissions1760000023000 } from './migrations/1760000023000-family-account-permissions.js';
import { FamilyConsolidation1760000024000 } from './migrations/1760000024000-family-consolidation.js';
import { FamilyRuntimeCleanup1760000025000 } from './migrations/1760000025000-family-runtime-cleanup.js';
import { FamilyVisibilitySets1760000026000 } from './migrations/1760000026000-family-visibility-sets.js';
import { LoginThrottle1760000027000 } from './migrations/1760000027000-login-throttle.js';
import { MapSettings1760000028000 } from './migrations/1760000028000-map-settings.js';
import { LocalMapRecognition1760000029000 } from './migrations/1760000029000-local-map-recognition.js';
import { FamilySessionContext1760000030000 } from './migrations/1760000030000-family-session-context.js';
import { Documents1760000031000 } from './migrations/1760000031000-documents.js';
import { ApplicationAccess1760000032000 } from './migrations/1760000032000-application-access.js';
import { Home1760000033000 } from './migrations/1760000033000-home.js';
import { EcosystemCompletion1760000034000 } from './migrations/1760000034000-ecosystem-completion.js';
import { HomeFinance1760000035000 } from './migrations/1760000035000-home-finance.js';
import { HomeRecipeImages1760000036000 } from './migrations/1760000036000-home-recipe-images.js';
import { CloseFamilyRegistration1760000046000 } from './migrations/1760000046000-close-family-registration.js';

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
      Initial1760000000000,
      MediaCatalog1760000001000,
      TakeoutImport1760000002000,
      MediaProcessing1760000003000,
      MediaManagement1760000004000,
      Albums1760000005000,
      MediaSearch1760000006000,
      Operations1760000007000,
      AdminAudit1760000008000,
      FamilyAdmin1760000009000,
      SingleAdmin1760000010000,
      WebImport1760000011000,
      MediaTimeline1760000012000,
      AlbumFolders1760000013000,
      MediaOrganization1760000014000,
      MetadataReview1760000015000,
      MediaReviewQueue1760000016000,
      Phase05ImportRecovery1760000017000,
      Phase05ImportReport1760000018000,
      PhotoGroups1760000019000,
      SmartAlbums1760000020000,
      FamilyLibrary1760000021000,
      FamilyAccess1760000022000,
      FamilyAccountPermissions1760000023000,
      FamilyConsolidation1760000024000,
      FamilyRuntimeCleanup1760000025000,
      FamilyVisibilitySets1760000026000,
      LoginThrottle1760000027000,
      MapSettings1760000028000,
      LocalMapRecognition1760000029000,
      FamilySessionContext1760000030000,
      Documents1760000031000,
      ApplicationAccess1760000032000,
      Home1760000033000,
      EcosystemCompletion1760000034000,
      HomeFinance1760000035000,
      HomeRecipeImages1760000036000,
      CloseFamilyRegistration1760000046000,
      UploadLimits1760000047000,
      Presentations1760000048000,
      Analysis1760000049000,
    ],
  });
}
