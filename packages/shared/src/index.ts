import { z } from 'zod';

export {
  type Album,
  type AlbumInput,
  type AlbumOrigin,
  type AlbumUpdate,
  albumInputSchema,
  albumUpdateSchema,
} from './albums.js';

export type {
  MediaCursor,
  MediaDerivative,
  MediaItem,
  MediaLocation,
  MediaManagement,
  MediaPage,
  MediaSearch,
  MediaUpdate,
  MediaView,
} from './media-catalog.js';
export {
  mediaSearchFields,
  mediaSearchSchema,
  mediaUpdateSchema,
  mediaViews,
} from './media-catalog.js';

export {
  type MediaMetadata,
  type MediaMime,
  mediaMetadataSchema,
} from './media-metadata.js';

export const API_PREFIX = '/api/v1';
export const roles = ['USER', 'ADMIN'] as const;
export type Role = (typeof roles)[number];

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const password = z.string().min(12).max(128);
export const loginSchema = z.strictObject({
  email,
  password: z.string().min(1).max(128),
});
export const registerSchema = z.strictObject({
  email,
  password,
  name: z.string().trim().min(2).max(80),
});
export const refreshSchema = z.strictObject({
  refreshToken: z.base64url().length(43),
});
export type Login = z.infer<typeof loginSchema>;
export type Registration = z.infer<typeof registerSchema>;

export interface UserProfile {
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
  error: { code: string; message: string; requestId: string };
}
export type AccountSession = {
  id: string;
  channel: 'web' | 'android';
  expiresAt: string;
  current: boolean;
};

export type PhotoMatches = {
  available: boolean;
  items: {
    id: string;
    title: string | null;
    originalName: string;
    possibleBurst: boolean;
  }[];
};
export type TakeoutInbox = {
  available: boolean;
  storageReady: boolean;
  sources: { id: string; name: string; kind: 'folder' | 'zip' }[];
  active: null | {
    status: 'running' | 'finished' | 'failed' | 'cancelled';
    completed: number;
    total: number;
  };
};

export type TakeoutPreview = {
  media: number;
  photos: number;
  videos: number;
  unmatchedMedia: number;
  ambiguous: number;
};
