import { z } from 'zod';

export {
  type Album,
  type AlbumInput,
  type AlbumOrigin,
  type AlbumUpdate,
  albumInputSchema,
  albumUpdateSchema,
} from './albums.js';
export {
  type FamilyPermissionChange,
  type FamilyPermissionPage,
  type FamilyPermissionRow,
  type FamilyRole,
  type FamilyStatus,
  familyMemberRoleSchema,
  familyRoleSchema,
  familyRoles,
} from './family.js';
export { historyLabel } from './family-history.js';
export type {
  DerivativeScan,
  FileIntegrity,
  MediaCursor,
  MediaDerivative,
  MediaItem,
  MediaLocation,
  MediaMaintenance,
  MediaManagement,
  MediaPage,
  MediaPeriod,
  MediaSearch,
  MediaTimeline,
  MediaTimelineScope,
  MediaUpdate,
  MediaView,
  ProcessingFailure,
  StorageOverview,
} from './media-catalog.js';
export {
  derivativeScanSchema,
  mediaFormats,
  mediaOrigins,
  mediaPeriodSchema,
  mediaRetrySchema,
  mediaSearchFields,
  mediaSearchSchema,
  mediaTimelineSchema,
  mediaTimelineScopeSchema,
  mediaTimelineTimeSchema,
  mediaUpdateSchema,
  mediaViews,
  processingFailures,
  validMediaSearchBounds,
} from './media-catalog.js';
export {
  type MediaMetadata,
  type MediaMime,
  mediaMetadataSchema,
} from './media-metadata.js';
export {
  addToAlbumsSchema,
  type FolderInput,
  type FolderReference,
  type FolderUpdate,
  folderInputSchema,
  folderUpdateSchema,
  type OrganizationEntry,
  type OrganizationMove,
  type OrganizationPage,
  type OrganizationQuery,
  type OrganizationSort,
  organizationMoveSchema,
  organizationQuerySchema,
  organizationSorts,
} from './organization.js';
export {
  type PhotoGroup,
  type PhotoGroupInput,
  type PhotoGroupKind,
  type PhotoGroupPage,
  type PhotoMatches,
  type PhotoReference,
  photoGroupInputSchema,
  photoGroupKinds,
  photoRepresentativeSchema,
} from './photo-groups.js';
export {
  type GpsAuditKind,
  type GpsAuditPage,
  gpsAuditKinds,
  type MapSettings,
  type MapStatus,
  type MediaBounds,
  mapSettingsSchema,
  mapThemes,
  mediaAreaSchema,
  type PhotoPlace,
  type PlaceLabel,
  type PlaceMatch,
  parseMediaArea,
  placeLabelSchema,
} from './places.js';

export const API_PREFIX = '/api/v1';
export {
  distanceInMeters,
  gpsFields,
  latitudeSchema,
  longitudeSchema,
  wrapLongitude,
} from './gps.js';
export {
  type HomeCountry,
  type HomeCurrency,
  homeCountries,
  homeCountryFor,
  homeCurrencies,
} from './home-finance.js';
export const roles = ['USER', 'ADMIN'] as const;
export type Role = (typeof roles)[number];

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
export const memberPasswordMinimum = 4;
export const administratorPasswordMinimum = 12;
export const accountPasswordSchema = z
  .string()
  .min(memberPasswordMinimum)
  .max(128);
export const administratorPasswordSchema = accountPasswordSchema.min(
  administratorPasswordMinimum,
);
export const changePasswordSchema = z.strictObject({
  currentPassword: z.string().min(1).max(128),
  newPassword: accountPasswordSchema,
});
export type PasswordChange = z.infer<typeof changePasswordSchema>;
export type ManagedAccount = Pick<UserProfile, 'id' | 'name' | 'email'>;
export const loginSchema = z.strictObject({
  email,
  password: z.string().min(1).max(128),
});
export const registerSchema = z.strictObject({
  email,
  password: accountPasswordSchema,
  name: z.string().trim().min(2).max(80),
});
export const refreshSchema = z.strictObject({
  refreshToken: z.base64url().length(43),
});
export type Login = z.infer<typeof loginSchema>;
export type Registration = z.infer<typeof registerSchema>;

export interface UserProfile {
  passwordTemporary?: boolean;
  administratorPasswordRequired?: boolean;
  id: string;
  email: string;
  name: string;
  role: Role;
  createdAt: string;
}
export interface AndroidTokens {
  accessToken: string;
  refreshToken: string;
}
export interface ApiFailure {
  error: {
    code: string;
    message: string;
    requestId: string;
    issues?: FormIssue[];
  };
}

import type { FormIssue } from './form-issues.js';

export { type FormIssue, formIssues } from './form-issues.js';
export type AccountSession = {
  id: string;
  channel: 'web' | 'android';
  expiresAt: string;
  current: boolean;
};

export type TakeoutInbox = {
  available: boolean;
  storageReady: boolean;
  sources: {
    id: string;
    name: string;
    kind: 'folder' | 'zip';
    disk?: boolean;
  }[];
  active: null | {
    status: 'running' | 'finished' | 'failed' | 'cancelled';
    completed: number;
    total: number;
  };
  jobs?: TakeoutJob[];
  preparations?: TakeoutPreparation[];
  folders?: { id: string; preview: TakeoutPreview | null; expiresAt: string }[];
};

export type TakeoutPreparation = {
  analysis?: 'queued' | 'checking' | 'ready' | 'failed' | null;
  id: string;
  expiresAt: string;
  parts: {
    name: string;
    size: number;
    folder?: true;
    uploaded?: number;
    received: boolean;
  }[];
};

export type TakeoutJob = {
  id: string;
  status: 'running' | 'finished' | 'failed' | 'cancelled' | 'interrupted';
  kind: 'folder' | 'archive' | 'inbox';
  completed: number;
  failed: number;
  total: number;
  preparationExpiresAt?: string | null;
  updatedAt?: string;
  results?: Partial<
    Record<
      | 'conserved'
      | 'verified'
      | 'incompatible'
      | 'auxiliary'
      | 'damaged'
      | 'pending'
      | 'cancelled',
      number
    >
  >;
};

export type TakeoutEntries = {
  items: {
    part: number;
    path: string;
    status: 'pending' | 'finished' | 'failed';
    errorCode: string | null;
    entryKind?:
      | 'media'
      | 'auxiliary'
      | 'incompatible'
      | 'damaged'
      | 'cancelled';
    result?:
      | 'pending'
      | 'conserved'
      | 'verified'
      | 'auxiliary'
      | 'incompatible'
      | 'damaged'
      | 'cancelled'
      | 'failed'
      | 'metadata_conflict';
  }[];
  nextOffset: number | null;
};

export type TakeoutPreview = {
  media: number;
  photos: number;
  videos: number;
  unmatchedMedia: number;
  ambiguous: number;
  scanned?: number;
  other?: number;
  invalidJson?: number;
  revision?: string;
  groups?: [path: string, count: number][];
  groupCount?: number;
};

export type TakeoutDestinations = {
  albumIds?: string[];
  tagIds?: string[];
  newAlbumName?: string;
  preserveFolders?: true;
};
export * from './android.js';
export * from './android-builder.js';
export * from './auth-return.js';
export * from './documents.js';
export * from './ecosystem.js';
export {
  ingredientQuantity,
  ingredientUnits,
  scaleIngredient,
  shoppingUnits,
} from './home-ingredients.js';
export { recipeImageMaxBytes, recipeImageSchema } from './home-recipe-image.js';
export * from './home-recurrence.js';
export * from './media-organization.js';
export * from './media-review.js';
export * from './media-streams.js';
export * from './presentations.js';
export * from './uploads.js';
