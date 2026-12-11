import { createHash } from 'node:crypto';
import type { PlaceLabel } from '@photos/shared';
import type { DataSource } from 'typeorm';
import { locationPoint } from './geography-sql.js';
import { askPhoton } from './map-providers.js';

const candidates = `
  FROM public.media item LEFT JOIN media_geocodes geo
    ON geo.owner_id = item.owner_id AND geo.media_id = item.id AND geo.point = (${locationPoint('item')})
  WHERE item.contribution_state = 'published' AND item.trashed_at IS NULL
    AND item.metadata->'location'->>'longitude' IS NOT NULL
    AND (geo.media_id IS NULL OR geo.status = 'pending')
    AND ($1 OR GREATEST(
        (item.metadata->>'importedAt')::timestamptz, (item.metadata->>'modifiedAt')::timestamptz) >= $2)
`;

export async function processNextGeocode(db: DataSource, origin?: string) {
  if (!origin) return false;
  return db.transaction(async (manager) => {
    const [lease] = await manager.query(
      "SELECT pg_try_advisory_xact_lock(hashtext('photos.geocoding')) AS acquired",
    );
    if (!lease?.acquired) return false;
    const [preferences]: {
      automatic: boolean;
      backfill: boolean;
      automatic_since: string | null;
    }[] =
      await manager.query(`SELECT automatic, backfill, automatic_since FROM map_preferences
        WHERE singleton AND geocoder = 'photon' AND allow_geocoding AND (automatic OR backfill) FOR UPDATE`);
    if (!preferences) return false;
    const args = [preferences.backfill, preferences.automatic_since];
    const [job]: {
      id: string;
      owner_id: string;
      point: string;
      attempts: number;
    }[] = await manager.query(
      `SELECT item.id, item.owner_id, (${locationPoint('item')}) AS point, COALESCE(geo.attempts,0) AS attempts
         ${candidates} AND COALESCE(geo.available_at, '-infinity') <= now()
         ORDER BY COALESCE(geo.available_at, '-infinity'), item.id LIMIT 1`,
      args,
    );
    if (!job) {
      if (preferences.backfill) {
        const [pending] = await manager.query(
          `SELECT EXISTS (SELECT 1 ${candidates}) AS pending`,
          args,
        );
        if (!pending?.pending)
          await manager.query(
            'UPDATE map_preferences SET backfill = false WHERE singleton',
          );
      }
      return false;
    }

    const provider = createHash('sha256').update(origin).digest('hex');
    let label: PlaceLabel | null = null;
    let status: 'pending' | 'resolved' | 'unavailable' | 'failed';
    const [cached]: { label: PlaceLabel | null }[] = await manager.query(
      'SELECT label FROM geocode_cache WHERE provider = $1 AND point = $2 AND expires_at > now()',
      [provider, job.point],
    );
    if (cached) {
      label = cached.label;
      status = label ? 'resolved' : 'unavailable';
    } else {
      const [latitude, longitude] = job.point.split(',').map(Number);
      if (latitude === undefined || longitude === undefined) return false;
      try {
        const [match] = await askPhoton(origin, { latitude, longitude });
        label = match?.label ?? null;
        status = label ? 'resolved' : 'unavailable';
      } catch {
        status = job.attempts >= 2 ? 'failed' : 'pending';
      }
      if (status === 'resolved' || status === 'unavailable') {
        await manager.query(
          'DELETE FROM geocode_cache WHERE expires_at <= now()',
        );
        await manager.query(
          `INSERT INTO geocode_cache VALUES ($1,$2,$3,now() + interval '30 days')
          ON CONFLICT (provider,point) DO UPDATE SET label = EXCLUDED.label, expires_at = EXCLUDED.expires_at`,
          [provider, job.point, label],
        );
      }
    }
    await manager.query(
      `INSERT INTO media_geocodes (owner_id,media_id,point,status,attempts,available_at,label)
       SELECT $1,$2,$3,$4,$5::smallint,now() + $5::smallint * interval '1 minute',$6
       FROM public.media item WHERE item.owner_id = $1 AND item.id = $2 AND (${locationPoint('item')}) = $3
       ON CONFLICT (owner_id,media_id) DO UPDATE SET point = EXCLUDED.point, status = EXCLUDED.status,
         attempts = EXCLUDED.attempts, available_at = EXCLUDED.available_at, label = EXCLUDED.label`,
      [job.owner_id, job.id, job.point, status, job.attempts + 1, label],
    );
    return true;
  });
}
