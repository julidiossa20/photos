import type { DataSource, EntityManager } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
export const uploadLimits = z.strictObject({
  media: z.number().int().min(1).max(2048).nullable(),
  documents: z.number().int().min(1).max(512).nullable(),
  folder: z.number().int().min(1).max(16384).nullable(),
});

export async function readLimits(db: DataSource | EntityManager) {
  const [row] = await db.query(
    'SELECT media_mib as media, document_mib as documents, folder_mib as folder FROM family_registration WHERE singleton',
  );
  return uploadLimits.parse(row);
}
export function enforceSize(size: number, limit: number | null, label: string) {
  if (limit !== null && size > limit * 1024 ** 2)
    throw new HttpError(
      413,
      'UPLOAD_LIMIT',
      label +
        ' supera el límite de ' +
        limit +
        ' MiB establecido por administración.',
    );
}
