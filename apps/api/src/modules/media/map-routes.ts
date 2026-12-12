import {
  type MapSettings,
  mapSettingsSchema,
  mediaSearchFields,
  type PlaceLabel,
} from '@photos/shared';
import type { Router } from 'express';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import type { Config } from '../../config/env.js';
import { parseInput } from '../../middlewares/validation.js';
import {
  currentFamily,
  libraryOwner,
  requireFamilyAdministrator,
} from '../family/scope.js';
import { type Location, selectLocation } from '../metadata/location.js';
import { findMedia } from './catalog.js';
import { locationPoint } from './geography-sql.js';
import { auditLocations, gpsAuditQuery } from './gps-audit.js';
import { recognizeLocalPlace } from './local-geocoder.js';
import { askPhoton, openFreeMapAsset } from './map-providers.js';
import { mediaRequestLimit } from './organization-routes.js';
import { geographicBounds, geographicHierarchy } from './places.js';

const filters = {
  kind: mediaSearchFields.kind,
  from: mediaSearchFields.from,
  to: mediaSearchFields.to,
  geoFolder: mediaSearchFields.geoFolder,
};
export const placesFilters = z.strictObject(filters);
const empty = z.strictObject({});

async function preferences(db: DataSource) {
  const [settings]: (MapSettings & {
    backfill: boolean;
    recognizeLocal: boolean;
  })[] = await db.query(
    `SELECT tiles,theme,allow_tiles AS "allowTiles",geocoder,allow_geocoding AS "allowGeocoding",automatic,
     recognize_local AS "recognizeLocal",backfill
     FROM map_preferences WHERE singleton`,
  );
  if (!settings)
    throw new HttpError(
      503,
      'MAPS_NOT_CONFIGURED',
      'La configuración de mapas no está disponible.',
    );
  return settings;
}

export function mountMaps(router: Router, db: DataSource, config: Config) {
  const administer = () => {
    if (!currentFamily())
      throw new HttpError(403, 'FORBIDDEN', 'Acceso denegado.');
    requireFamilyAdministrator();
  };
  router.get('/maps/settings', async (req, res) => {
    parseInput(empty, req.query);
    res.json({
      ...(await preferences(db)),
      photonConfigured: Boolean(config.PHOTOS_PHOTON_URL),
    });
  });
  router.patch('/maps/settings', async (req, res) => {
    administer();
    parseInput(empty, req.query);
    const data = parseInput(mapSettingsSchema, req.body);
    if (
      data.allowGeocoding &&
      !config.PHOTOS_PHOTON_URL &&
      !(await preferences(db)).allowGeocoding
    )
      throw new HttpError(
        409,
        'NO_GEOCODER',
        'Configura una instancia privada de Photon antes de autorizar consultas.',
      );
    await db.query(
      `UPDATE map_preferences SET tiles=$1,theme=$2,allow_tiles=$3,geocoder=$4,allow_geocoding=$5,
      automatic=$6::boolean, automatic_since=CASE WHEN $6::boolean AND NOT automatic THEN now() ELSE automatic_since END,
      backfill=backfill AND $5::boolean, recognize_local=COALESCE($7::boolean,recognize_local),
      updated_at=now() WHERE singleton`,
      [
        data.tiles,
        data.theme,
        data.allowTiles,
        data.geocoder,
        data.allowGeocoding,
        data.automatic,
        data.recognizeLocal ?? null,
      ],
    );
    res.sendStatus(204);
  });
  router.post('/maps/backfill', async (req, res) => {
    administer();
    parseInput(empty, req.query);
    parseInput(empty, req.body);
    if (!config.PHOTOS_PHOTON_URL)
      throw new HttpError(
        409,
        'NO_GEOCODER',
        'Configura Photon antes de resolver ubicaciones.',
      );
    const changed: unknown[] = await db.query(`WITH changed AS (
      UPDATE map_preferences SET backfill = true WHERE singleton AND geocoder = 'photon' AND allow_geocoding RETURNING singleton
    ) SELECT singleton FROM changed`);
    if (!changed.length)
      throw new HttpError(
        409,
        'NO_GEOCODER',
        'Autoriza la consulta al proveedor antes de resolver ubicaciones.',
      );
    await db.query(
      `UPDATE media_geocodes SET status = 'pending', attempts = 0, available_at = now()
      WHERE owner_id = $1 AND status = 'failed'`,
      [libraryOwner(res.locals)],
    );
    res.sendStatus(204);
  });
  router.get('/maps/asset', mediaRequestLimit(1200), async (req, res) => {
    const { path } = parseInput(
      z.strictObject({ path: z.string().max(512) }),
      req.query,
    );
    const settings = await preferences(db);
    if (!settings.allowTiles || settings.tiles !== 'openfreemap')
      throw new HttpError(
        403,
        'EXTERNAL_MAP_DISABLED',
        'La cartografía externa está desactivada.',
      );
    const asset = await openFreeMapAsset(path);
    res.type(asset.type).send(asset.bytes);
  });
  router.get('/maps/search', mediaRequestLimit(20), async (req, res) => {
    const { q } = parseInput(
      z.strictObject({ q: z.string().trim().min(2).max(120) }),
      req.query,
    );
    const settings = await preferences(db);
    if (
      !settings.allowGeocoding ||
      settings.geocoder !== 'photon' ||
      !config.PHOTOS_PHOTON_URL
    )
      throw new HttpError(
        403,
        'GEOCODING_DISABLED',
        'La búsqueda de direcciones está desactivada.',
      );
    res.json(await askPhoton(config.PHOTOS_PHOTON_URL, { query: q }));
  });
  router.get('/maps/check', mediaRequestLimit(10), async (req, res) => {
    administer();
    const { service } = parseInput(
      z.strictObject({ service: z.enum(['tiles', 'geocoding']) }),
      req.query,
    );
    const settings = await preferences(db);
    if (
      service === 'tiles' &&
      settings.tiles === 'openfreemap' &&
      settings.allowTiles
    ) {
      await openFreeMapAsset('/styles/liberty');
      await openFreeMapAsset('/planet');
    } else if (
      service === 'geocoding' &&
      settings.geocoder === 'photon' &&
      settings.allowGeocoding &&
      config.PHOTOS_PHOTON_URL
    ) {
      await askPhoton(config.PHOTOS_PHOTON_URL, {
        latitude: 6.25,
        longitude: -75.57,
      });
    } else {
      throw new HttpError(
        409,
        'MAP_SERVICE_DISABLED',
        'Guarda y autoriza el servicio antes de comprobar la conexión.',
      );
    }
    res.sendStatus(204);
  });
  router.get('/maps/bounds', async (req, res) => {
    res.json(
      await geographicBounds(
        db,
        libraryOwner(res.locals),
        parseInput(placesFilters, req.query),
      ),
    );
  });
  router.get('/maps/gps-audit', async (req, res) => {
    administer();
    res.json(
      await auditLocations(
        db,
        libraryOwner(res.locals),
        parseInput(gpsAuditQuery, req.query),
      ),
    );
  });
  router.get('/maps/hierarchy', async (req, res) => {
    const { path, ...search } = parseInput(
      z.strictObject({
        ...filters,
        path: z
          .string()
          .max(3000)
          .transform((input, ctx) => {
            try {
              return JSON.parse(input) as unknown;
            } catch {
              ctx.addIssue({ code: 'custom', message: 'Ruta inválida' });
              return z.NEVER;
            }
          })
          .pipe(z.array(z.string().min(1).max(512)).max(5))
          .optional(),
      }),
      req.query,
    );
    res.json(
      await geographicHierarchy(
        db,
        libraryOwner(res.locals),
        search,
        path ?? [],
      ),
    );
  });
  router.get('/:id/map-location', async (req, res) => {
    const { id } = parseInput(z.strictObject({ id: z.uuid() }), req.params);
    parseInput(empty, req.query);
    const owner = libraryOwner(res.locals);
    const item = await findMedia(db, owner, id);
    const [result]: { label: PlaceLabel | null; status: string }[] =
      await db.query(
        `SELECT geo.label,geo.status FROM media item JOIN media_geocodes geo ON (item.owner_id,item.id)=(geo.owner_id,geo.media_id)
        WHERE item.owner_id=$1 AND item.id=$2 AND item.metadata_revision=$3 AND geo.point=(${locationPoint('item')})`,
        [owner, id, item.metadata_revision],
      );
    const point = item.metadata.location;
    const label =
      result?.label ??
      (point && (await preferences(db)).recognizeLocal
        ? recognizeLocalPlace(point.latitude, point.longitude)
        : null);
    const admin = currentFamily()?.role === 'administrator';
    const storedCandidates = admin ? item.metadata.candidates.location : [];
    const original = selectLocation(
      storedCandidates.filter(({ source }) => source !== 'user'),
    );
    const duplicates: { candidate: Location }[] = admin
      ? await db.query(
          `SELECT DISTINCT candidate FROM media_sources origin
            CROSS JOIN LATERAL jsonb_array_elements(origin.metadata->'candidates'->'location') candidate
            WHERE origin.owner_id=$1 AND origin.media_id=$2 ORDER BY candidate`,
          [owner, id],
        )
      : [];
    const distinct = new Map<string, Location>();
    for (const candidate of [
      ...storedCandidates,
      ...duplicates.map((row) => row.candidate),
    ]) {
      distinct.set(
        JSON.stringify([
          candidate.source,
          candidate.latitude,
          candidate.longitude,
          candidate.altitude,
        ]),
        candidate,
      );
    }
    res.json({
      location: item.metadata.location,
      original,
      candidates: [...distinct.values()],
      label,
      status: label ? 'resolved' : (result?.status ?? 'unknown'),
      revision: item.metadata_revision,
    });
  });
}
