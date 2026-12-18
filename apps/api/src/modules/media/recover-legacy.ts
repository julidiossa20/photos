import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { maintenanceCatalog } from '../family/maintenance.js';
import { lockFamily } from '../family/scope.js';
import { shareOriginal } from '../storage/originals.js';
import type { StorageSettings } from '../storage/volume.js';

export async function recoverLegacyCatalog(
  db: DataSource,
  storage: StorageSettings,
  actor: string,
  previousCatalog: string,
) {
  const legacy = z.uuid().parse(previousCatalog);
  const family = await maintenanceCatalog(db, actor);
  const [archived]: { personal_owner: string }[] = await db.query(
    'SELECT personal_owner FROM libraries WHERE id = $1 AND personal_owner IS NOT NULL',
    [legacy],
  );
  if (!archived) throw new Error('Elige un catálogo histórico.');
  let recovered = 0;
  let after: string | null = null;
  for (;;) {
    const page: {
      id: string;
      sha256: string;
      size_bytes: string;
      favorite: boolean;
    }[] = await db.query(
      `SELECT item.id,item.sha256,item.favorite,original.size_bytes FROM media item JOIN media_objects original USING(owner_id,sha256)
       WHERE item.owner_id = $1 AND ($2::uuid IS NULL OR item.id > $2) ORDER BY item.id LIMIT 100`,
      [legacy, after],
    );
    if (!page.length) return { recovered };
    for (const item of page) {
      const confirmed = await db.transaction(async (manager) => {
        await lockFamily(manager, family);
        if ((await maintenanceCatalog(manager, actor)) !== family)
          throw new Error('El catálogo activo cambió.');
        const key = `legacy:${legacy}:${item.id}`;
        const [recorded] = await manager.query(
          'SELECT 1 FROM media_sources WHERE owner_id = $1 AND source_key = $2',
          [family, key],
        );
        if (recorded) return false;
        if (storage.quotaBytes !== undefined) {
          const [quota] = await manager.query(
            `SELECT EXISTS (SELECT 1 FROM media_objects WHERE owner_id = $1 AND sha256 = $2)
              OR COALESCE(sum(size_bytes),0) + $3::bigint <= $4::bigint AS allowed
             FROM media_objects WHERE owner_id = $1`,
            [family, item.sha256, item.size_bytes, storage.quotaBytes],
          );
          if (!quota?.allowed)
            throw new Error('El catálogo familiar alcanzó su cuota.');
        }
        await shareOriginal(
          storage,
          legacy,
          family,
          item.sha256,
          Number(item.size_bytes),
        );
        await manager.query(
          `INSERT INTO media_objects(owner_id,sha256,size_bytes,mime)
           SELECT $1,sha256,size_bytes,mime FROM media_objects WHERE owner_id = $2 AND sha256 = $3 ON CONFLICT DO NOTHING`,
          [family, legacy, item.sha256],
        );
        const proposed = randomUUID();
        await manager.query(
          `INSERT INTO media(id,owner_id,sha256,sort_at,metadata,trashed_at,metadata_revision,review_state,review_revision,reviewed_at)
           SELECT $1,$2,sha256,sort_at,jsonb_set(metadata,'{id}',to_jsonb($1::uuid)),trashed_at,metadata_revision,
             review_state,review_revision,reviewed_at FROM media WHERE owner_id = $3 AND id = $4
           ON CONFLICT(owner_id,sha256) DO NOTHING`,
          [proposed, family, legacy, item.id],
        );
        const [target]: { id: string }[] = await manager.query(
          'SELECT id FROM media WHERE owner_id = $1 AND sha256 = $2',
          [family, item.sha256],
        );
        if (!target)
          throw new Error('El catálogo no pudo recuperar el archivo.');
        if (target.id === proposed && item.favorite)
          await manager.query(
            'INSERT INTO family_favorites(owner_id,media_id,user_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
            [family, target.id, archived.personal_owner],
          );
        await manager.query(
          `INSERT INTO media_sources(id,owner_id,media_id,source_key,metadata,private_tags,imported_by)
           SELECT $1,$2,$3,$4,jsonb_set(metadata,'{id}',to_jsonb($3::uuid)),'{}',$5
           FROM media WHERE owner_id = $6 AND id = $7`,
          [randomUUID(), family, target.id, key, actor, legacy, item.id],
        );
        await manager.query(
          'INSERT INTO processing_jobs(media_id,owner_id) VALUES($1,$2) ON CONFLICT DO NOTHING',
          [target.id, family],
        );
        return true;
      });
      if (confirmed) recovered++;
      after = item.id;
    }
  }
}
