import {
  type Original,
  type SaveOriginal,
  withValidatedOriginal,
} from '@photos/storage/originals';
import type { StorageSettings } from '@photos/storage/volume';
import { detectMediaFormat } from './formats.js';

export * from '@photos/storage/originals';

type PhotoOriginal = Original<Awaited<ReturnType<typeof detectMediaFormat>>>;

export async function saveOriginal(
  settings: StorageSettings,
  input: SaveOriginal,
) {
  return withStagedOriginal(settings, input, (_original, publish) => publish());
}

export async function withStagedOriginal<T>(
  settings: StorageSettings,
  input: SaveOriginal,
  use: (
    staged: PhotoOriginal & { path: string },
    publish: () => Promise<PhotoOriginal & { reused: boolean }>,
  ) => Promise<T>,
) {
  return withValidatedOriginal(settings, input, detectMediaFormat, use);
}
