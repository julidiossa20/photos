import { createHash } from 'node:crypto';
import { distanceInMeters, type PlaceLabel } from '@photos/shared';
import type { DataSource } from 'typeorm';
import { locationPoint, validLocation } from './geography-sql.js';
import { recognizeLocalPlace } from './local-geocoder.js';
import { askPhoton } from './map-providers.js';

const candidates = `
  FROM public.media item LEFT JOIN media_geocodes geo
    ON geo.owner_id = item.owner_id AND geo.media_id = item.id AND geo.point = (${locationPoint('item')})
  WHERE item.contribution_state = 'published' AND item.trashed_at IS NULL
    AND item.metadata->'location'->>'longitude' IS NOT NULL
    AND (${validLocation('item')})
    AND (geo.media_id IS NULL OR geo.provider <> $3 OR geo.status = 'pending')
    AND ($1::boolean OR GREATEST(
        (item.metadata->>'importedAt')::timestamptz, (item.metadata->>'modifiedAt')::timestamptz) >= $2::timestamptz)
`;

export async function processNextGeocode(db: DataSource, origin?: string) {
  return db.transaction(async (manager) => {
    const [lease] = await manager.query(
      "SELECT pg_try_advisory_xact_lock(hashtext('photos.geocoding')) AS acquired",
    );
    if (!lease?.acquired) return false;
    const [preferences]: {
      backfill: boolean;
      automatic_since: string | null;
      recognize_local: boolean;
      photon: boolean;
    }[] =
      await manager.query(`SELECT backfill, automatic_since, recognize_local,
        geocoder = 'photon' AND allow_geocoding AND (automatic OR backfill) AS photon
        FROM map_preferences WHERE singleton FOR UPDATE`);
    if (!preferences) return false;
    type Job = {
      id: string;
      owner_id: string;
      point: string;
      attempts: number;
    };
    const findJob = async (args: [boolean, string | null, string]) => {
      const [job]: Job[] = await manager.query(
        `SELECT item.id, item.owner_id, (${locationPoint('item')}) AS point,
           CASE WHEN geo.provider = $3 THEN geo.attempts ELSE 0 END AS attempts
         ${candidates}
         AND ($3 = 'photon' OR geo.media_id IS NULL)
         AND (geo.provider IS DISTINCT FROM $3 OR geo.available_at <= now())
         ORDER BY COALESCE(geo.available_at, '-infinity'), item.id LIMIT 1`,
        args,
      );
      return job;
    };
    let photon = preferences.photon ? origin : undefined;
    let job: Job | undefined;
    if (photon) {
      const args: [boolean, string | null, string] = [
        preferences.backfill,
        preferences.automatic_since,
        'photon',
      ];
      job = await findJob(args);
      if (!job && preferences.backfill) {
        const [pending] = await manager.query(
          `SELECT EXISTS (SELECT 1 ${candidates}) AS pending`,
          args,
        );
        if (!pending?.pending)
          await manager.query(
            'UPDATE map_preferences SET backfill = false WHERE singleton',
          );
      }
    }
    if (!job && preferences.recognize_local) {
      photon = undefined;
      job = await findJob([true, null, 'natural-earth']);
    }
    if (!job) return false;
    const source = photon ? 'photon' : 'natural-earth';

    const provider = photon
      ? createHash('sha256').update(`v2:${photon}`).digest('hex')
      : 'natural-earth-5.1.2-exact';
    const [latitude, longitude] = job.point.slice(3).split(',').map(Number);
    if (latitude === undefined || longitude === undefined) return false;
    const queryPoint = {
      latitude: Number(latitude.toFixed(5)),
      longitude: Number(longitude.toFixed(5)),
    };
    const cachePoint = photon
      ? `${queryPoint.latitude},${queryPoint.longitude}`
      : job.point;
    let label: PlaceLabel | null = null;
    let status: 'pending' | 'resolved' | 'unavailable' | 'failed';
    const [cached]: { label: PlaceLabel | null }[] = await manager.query(
      'SELECT label FROM geocode_cache WHERE provider = $1 AND point = $2 AND expires_at > now()',
      [provider, cachePoint],
    );
    if (cached) {
      label = cached.label;
      status = label ? 'resolved' : 'unavailable';
    } else {
      try {
        if (photon) {
          const [match] = await askPhoton(photon, queryPoint);
          if (match) {
            const distance = distanceInMeters(queryPoint, match);
            if (distance <= 100) label = match.label;
            else if (distance <= 2000)
              label = {
                ...match.label,
                name: null,
                locality: null,
                street: null,
                houseNumber: null,
                precision: 'approximate-area',
              };
          }
        } else {
          label = recognizeLocalPlace(latitude, longitude);
        }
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
          [provider, cachePoint, label],
        );
      }
    }
    if (!label && photon && preferences.recognize_local)
      label = recognizeLocalPlace(latitude, longitude);
    await manager.query(
      `INSERT INTO media_geocodes (owner_id,media_id,point,status,attempts,available_at,label,provider)
       SELECT $1,$2,$3,$4,$5::smallint,now() + $5::smallint * interval '1 minute',$6,$7
       FROM public.media item WHERE item.owner_id = $1 AND item.id = $2 AND (${locationPoint('item')}) = $3
       ON CONFLICT (owner_id,media_id) DO UPDATE SET point = EXCLUDED.point, status = EXCLUDED.status,
         attempts = EXCLUDED.attempts, available_at = EXCLUDED.available_at, provider = EXCLUDED.provider,
         label = COALESCE(EXCLUDED.label, CASE WHEN media_geocodes.point = EXCLUDED.point
           AND media_geocodes.label->>'source' = 'natural-earth' THEN media_geocodes.label END)`,
      [
        job.owner_id,
        job.id,
        job.point,
        status,
        job.attempts + 1,
        label,
        source,
      ],
    );
    return true;
  });
}
