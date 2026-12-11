import {
  mapSettingsSchema,
  mediaSearchFields,
  type MapSettings,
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
import { findMedia } from './catalog.js';
import { locationPoint } from './geography-sql.js';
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
  const [settings]: (MapSettings & { backfill: boolean })[] = await db.query(
    `SELECT tiles,theme,allow_tiles AS "allowTiles",geocoder,allow_geocoding AS "allowGeocoding",automatic,backfill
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
    if (data.allowGeocoding && !config.PHOTOS_PHOTON_URL)
      throw new HttpError(
        409,
        'NO_GEOCODER',
        'Configura una instancia privada de Photon antes de autorizar consultas.',
      );
    await db.query(
      `UPDATE map_preferences SET tiles=$1,theme=$2,allow_tiles=$3,geocoder=$4,allow_geocoding=$5,
      automatic=$6, automatic_since=CASE WHEN $6 AND NOT automatic THEN now() ELSE automatic_since END,
      backfill=backfill AND $5, updated_at=now() WHERE singleton`,
      [
        data.tiles,
        data.theme,
        data.allowTiles,
        data.geocoder,
        data.allowGeocoding,
        data.automatic,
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
  router.get('/maps/bounds', async (req, res) => {
    res.json(
      await geographicBounds(
        db,
        libraryOwner(res.locals),
        parseInput(placesFilters, req.query),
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
        WHERE item.owner_id=$1 AND item.id=$2 AND geo.point=(${locationPoint('item')})`,
        [owner, id],
      );
    const original =
      currentFamily()?.role === 'administrator'
        ? (item.metadata.candidates.location.find(
            ({ source }) => source !== 'user',
          ) ?? null)
        : null;
    res.json({
      location: item.metadata.location,
      original,
      label: result?.label ?? null,
      status: result?.status ?? 'unknown',
      revision: item.metadata_revision,
    });
  });
}
