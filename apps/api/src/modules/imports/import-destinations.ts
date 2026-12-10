import { randomUUID } from 'node:crypto';
import { albumInputSchema } from '@photos/shared';
import type { EntityManager } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import { lockOrganization } from '../albums/organization-mutations.js';

export const importDestinationFields = {
  albumIds: z.array(z.uuid()).max(20).optional(),
  tagIds: z.array(z.uuid()).max(50).optional(),
  newAlbumName: albumInputSchema.shape.name.optional(),
  preserveFolders: z.literal(true).optional(),
};

export type Destinations = {
  albumIds?: string[];
  tagIds?: string[];
  newAlbumName?: string;
  preserveFolders?: true;
};

export function importGroups(media: { directory: string; path: string }[]) {
  const grouped = new Map<string, number>();
  for (const { directory, path } of media) {
    const takeout = /^(?:Takeout\/)?Google (?:Fotos|Photos)\//i.test(
      path.normalize('NFKC'),
    );
    if (
      directory === '.' ||
      (takeout && /^(?:Fotos del|Photos from) \d{4}(?:\/|$)/i.test(directory))
    )
      continue;
    grouped.set(directory, (grouped.get(directory) ?? 0) + 1);
  }
  return [...grouped].sort(([first], [second]) => first.localeCompare(second));
}

function nameConflict(name: string) {
  return new HttpError(
    409,
    'IMPORT_DESTINATION_CONFLICT',
    `Ya existe «${name}» en el destino. Elige un álbum existente, cambia el nombre o usa Solo en Fotografías.`,
  );
}

async function createAlbum(
  manager: EntityManager,
  owner: string,
  name: string,
  folderId: string | null,
) {
  const [existing] = await manager.query(
    `SELECT id FROM albums WHERE owner_id = $1 AND folder_id IS NOT DISTINCT FROM $2::uuid
      AND lower(name) = lower($3) LIMIT 1`,
    [owner, folderId, name],
  );
  if (existing) throw nameConflict(name);
  const id = randomUUID();
  await manager.query(
    'INSERT INTO albums (id, owner_id, name, folder_id) VALUES ($1, $2, $3, $4)',
    [id, owner, name, folderId],
  );
  return id;
}

export async function resolveImportDestinations(
  manager: EntityManager,
  owner: string,
  options: Destinations,
  groups: string[],
) {
  const { albumIds, tagIds, newAlbumName, preserveFolders } = options;
  if (
    Number(Boolean(albumIds?.length)) +
      Number(Boolean(newAlbumName)) +
      Number(Boolean(preserveFolders)) >
    1
  )
    throw new HttpError(
      400,
      'INVALID_INPUT',
      'Elige una sola opción de álbumes o carpetas.',
    );
  if (!newAlbumName && !preserveFolders) return { albumIds, tagIds };
  await lockOrganization(manager, owner);
  if (newAlbumName)
    return {
      albumIds: [await createAlbum(manager, owner, newAlbumName, null)],
      tagIds,
    };

  if (!groups.length)
    throw new HttpError(
      409,
      'IMPORT_DESTINATION_LIMIT',
      'La estructura no está disponible para este trabajo. Elige otro destino.',
    );
  const folders = new Map<string, string>();
  const groupAlbums: Record<string, string> = Object.create(null);
  for (const path of groups) {
    const raw = path.split('/');
    const names = raw.map((segment) => {
      const parsed = albumInputSchema.shape.name.safeParse(segment);
      if (!parsed.success)
        throw new HttpError(
          409,
          'IMPORT_DESTINATION_INVALID',
          'Algún nombre de carpeta no se puede conservar. Elige otro destino.',
        );
      return parsed.data;
    });
    const name = names.pop();
    if (!name || names.length > 12 || folders.size + groups.length > 100)
      throw new HttpError(
        409,
        'IMPORT_DESTINATION_LIMIT',
        'Hay demasiadas carpetas o niveles. Elige otro destino para estos archivos.',
      );
    let parent: string | null = null;
    for (const [index, folder] of names.entries()) {
      const key = raw.slice(0, index + 1).join('/');
      let id = folders.get(key);
      if (!id) {
        if (folders.size + groups.length >= 100)
          throw new HttpError(
            409,
            'IMPORT_DESTINATION_LIMIT',
            'Hay más de 100 carpetas y álbumes. Elige otro destino.',
          );
        const [existing] = await manager.query(
          `SELECT id FROM album_folders WHERE owner_id = $1 AND parent_id IS NOT DISTINCT FROM $2::uuid
            AND lower(name) = lower($3) LIMIT 1`,
          [owner, parent, folder],
        );
        if (existing) throw nameConflict(folder);
        id = randomUUID();
        await manager.query(
          'INSERT INTO album_folders (id, owner_id, name, parent_id) VALUES ($1, $2, $3, $4)',
          [id, owner, folder, parent],
        );
        folders.set(key, id);
      }
      parent = id;
    }
    groupAlbums[path] = await createAlbum(manager, owner, name, parent);
  }
  return { tagIds, groupAlbums };
}
