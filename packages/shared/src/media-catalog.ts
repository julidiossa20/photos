import type { MediaMime } from './media-metadata.js';

export type MediaItem = {
  id: string;
  kind: 'photo' | 'video';
  mime: MediaMime;
  size: number;
  title: string | null;
  originalName: string;
  capturedAt: string | null;
  localTime: string | null;
  width: number | null;
  height: number | null;
  archived: boolean | null;
  description: string | null;
  durationSeconds: number | null;
  processingStatus: 'pending' | 'running' | 'ready' | 'failed';
  camera: { make: string | null; model: string | null } | null;
  captureSource: string | null;
  hasLocation: boolean;
};
export type MediaLocation = {
  latitude: number;
  longitude: number;
  altitude: number | null;
};

export type MediaCursor = { sortAt: string; id: string };
export type MediaPage = { items: MediaItem[]; nextCursor: MediaCursor | null };
export type MediaDerivative = 'thumbnail' | 'preview';
