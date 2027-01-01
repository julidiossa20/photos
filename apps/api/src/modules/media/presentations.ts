import {
  formIssues,
  type Playback,
  type Presentation,
  presentationAllMatchesSchema,
  presentationMatchQuerySchema,
  presentationSchema,
  presentationSortSchema,
} from '@photos/shared';
import type { Router } from 'express';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';
import { parseInput } from '../../middlewares/validation.js';
import {
  currentFamily,
  libraryOwner,
  requireFamilyAdministrator,
} from '../family/scope.js';
import type { StorageSettings } from '../storage/volume.js';
import { sendDerivative } from './delivery.js';
import {
  allPresentationMatches,
  favoritesSql,
  presentationMatches,
  sortPresentationPhotos,
} from './presentation-search.js';
import { mediaSearchConditions } from './search.js';
import { libraryVisibility } from './timeline.js';

function localMinute(now: Date, zone: string) {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
}

export function isShowing(p: Presentation, now: Date) {
  if (!p.enabled || p.normal) return false;
  if (p.schedule === 'now') return true;
  const minute = localMinute(now, p.zone);
  if (p.schedule === 'once') return minute >= p.start && minute < p.end;
  const value = minute.slice(5);
  const start = p.start.slice(5);
  const end = p.end.slice(5);
  if (start === end) return false;
  return start < end
    ? value >= start && value < end
    : value >= start || value < end;
}

async function settings(
  db: DataSource,
  owner: string,
): Promise<Presentation[]> {
  const rows: { config: Presentation }[] = await db.query(
    "SELECT config FROM public.presentations WHERE owner_id=$1 ORDER BY (config->>'priority')::int DESC,id",
    [owner],
  );
  return rows.map((row) => presentationSchema.parse(row.config));
}

async function playback(
  db: DataSource,
  owner: string,
  now: Date,
): Promise<Playback> {
  const configs = await settings(db, owner);
  const normal = configs.find((p) => p.normal);
  const active = configs.filter((p) => isShowing(p, now));
  for (const special of active) {
    // Only the active, explicitly approved set can cross the scoped media view.
    const photos: { id: string }[] = await db.query(
      `SELECT item.id FROM public.media item
 JOIN public.processing_jobs job ON job.owner_id=item.owner_id AND job.media_id=item.id
 WHERE item.owner_id=$1 AND item.id=ANY($2::uuid[]) AND ${libraryVisibility}
 AND item.contribution_state='published' AND item.metadata->>'kind'='photo' AND job.status='ready'
 ORDER BY array_position($2::uuid[],item.id)`,
      [owner, special.approved],
    );
    if (photos.length)
      return {
        ids: photos.map((row) => row.id),
        special: special.id,
        name: special.name,
        seconds: special.seconds,
        autoplay: special.autoplay,
        transition: special.transition,
        expires: 60000 - (now.getTime() % 60000),
      };
  }
  if (normal && !normal.enabled) return { ids: [] };
  const ids = await candidates(db, owner, now, normal);
  return normal
    ? {
        ids,
        name: normal.name,
        seconds: normal.seconds,
        autoplay: normal.autoplay,
        transition: normal.transition,
      }
    : { ids };
}

async function candidates(
  db: DataSource,
  owner: string,
  now: Date,
  normal?: Presentation,
) {
  const criterion = normal?.criterion ?? 'all';
  const day = localMinute(now, normal?.zone ?? 'UTC').slice(0, 10);
  const filters: Record<Presentation['criterion'], string> = {
    all: 'true',
    random: 'true',
    month: 'left(taken,7)=left($3,7)',
    anniversary: 'substr(taken,6,2)=substr($3,6,2)',
    today:
      "substr(taken,6,5)=substr(CASE WHEN ($4->>'normal')='false' THEN $4->>'from' ELSE $3 END,6,5)",
    years: "taken<>'' AND left(taken,4)<left($3,4)",
    year: "left(taken,4)=($4->>'year')",
    range:
      "length(taken)>=10 AND left(taken,10) BETWEEN ($4->>'from') AND ($4->>'to')",
    favorites: favoritesSql(),
    album:
      "EXISTS (SELECT FROM album_media a WHERE a.owner_id=item.owner_id AND a.media_id=item.id AND a.album_id=($4->>'collection')::uuid)",
    folder:
      normal?.collection && criterion === 'folder'
        ? mediaSearchConditions(
            { geoFolder: normal.collection },
            () => "($4->>'collection')",
          ).join(' AND ')
        : 'false',
  };
  const order =
    criterion === 'random' || normal?.order === 'random'
      ? 'md5(item.id::text || $3)'
      : normal?.order === 'oldest'
        ? 'item.sort_at ASC'
        : 'item.sort_at DESC';
  const rows: { id: string }[] = await db.query(
    `SELECT item.id FROM media item
 JOIN public.processing_jobs job ON (job.owner_id,job.media_id)=(item.owner_id,item.id)
 CROSS JOIN LATERAL (SELECT photos_capture_key(item.metadata) AS taken) dates
 WHERE item.owner_id=$1 AND ${libraryVisibility}
 AND item.metadata->>'kind'='photo' AND job.status='ready'
 AND ($2::boolean IS FALSE OR item.contribution_state='published')
 AND $3::text IS NOT NULL AND $4::jsonb IS NOT NULL AND ${filters[criterion]}
 ORDER BY ${order},item.id LIMIT $5`,
    [owner, Boolean(currentFamily()), day, normal ?? {}, normal?.count ?? 12],
  );
  return rows.map((row) => row.id);
}

export function mountPresentations(
  router: Router,
  db: DataSource,
  storage: StorageSettings,
) {
  router.get('/presentations', async (_req, res) => {
    requireFamilyAdministrator();
    const configs = await settings(db, libraryOwner(res.locals));
    const now = new Date();
    const active = (await playback(db, libraryOwner(res.locals), now)).special;
    res.json(
      configs.map((p) => ({
        ...p,
        state: !p.enabled
          ? 'Desactivada'
          : p.normal
            ? 'Normal'
            : active === p.id
              ? 'Activa'
              : isShowing(p, now)
                ? 'En espera'
                : p.schedule === 'once' && localMinute(now, p.zone) >= p.end
                  ? 'Finalizada'
                  : 'Programada',
      })),
    );
  });
  router.post('/presentations/candidates', async (req, res) => {
    requireFamilyAdministrator();
    const draft = parseInput(presentationSchema, req.body);
    res.json(await candidates(db, libraryOwner(res.locals), new Date(), draft));
  });
  router.post('/presentations/matches', async (req, res) => {
    requireFamilyAdministrator();
    const query = parseInput(presentationMatchQuerySchema, req.body);
    res.json(await presentationMatches(db, libraryOwner(res.locals), query));
  });
  router.post('/presentations/matches/all', async (req, res) => {
    requireFamilyAdministrator();
    const query = parseInput(presentationAllMatchesSchema, req.body);
    res.json(await allPresentationMatches(db, libraryOwner(res.locals), query));
  });
  router.post('/presentations/sort', async (req, res) => {
    requireFamilyAdministrator();
    const query = parseInput(presentationSortSchema, req.body);
    res.json(await sortPresentationPhotos(db, libraryOwner(res.locals), query));
  });
  router.post('/presentations', async (req, res) => {
    requireFamilyAdministrator();
    const body = z
      .strictObject({
        config: presentationSchema,
        confirm: z.boolean(),
        remove: z.boolean(),
      })
      .safeParse(req.body);
    if (!body.success)
      throw new HttpError(
        400,
        'INVALID_INPUT',
        'La presentación tiene campos no válidos.',
        formIssues(body.error.issues),
      );
    const { config, confirm, remove } = body.data;
    const owner = libraryOwner(res.locals);
    await db.transaction(async (manager) => {
      if (remove) {
        await manager.query(
          'DELETE FROM public.presentations WHERE owner_id=$1 AND id=$2',
          [owner, config.id],
        );
        return;
      }
      if (!config.normal && config.enabled && !confirm)
        throw new HttpError(
          400,
          'APPROVAL_REQUIRED',
          'Confirma la publicación.',
        );
      if (config.approved.length && config.enabled) {
        const rows = await manager.query(
          `SELECT item.id FROM media item WHERE item.owner_id=$1 AND item.id=ANY($2::uuid[]) AND ${libraryVisibility}
 AND item.metadata->>'kind'='photo' AND ($3::boolean IS FALSE OR item.contribution_state='published') FOR SHARE`,
          [owner, config.approved, Boolean(currentFamily())],
        );
        if (rows.length !== config.approved.length)
          throw new HttpError(
            409,
            'INVALID_SELECTION',
            'Revisa las fotos seleccionadas.',
          );
      }
      await manager.query(
        `INSERT INTO public.presentations(owner_id,id,config) VALUES($1,$2,$3)
 ON CONFLICT(owner_id,id) DO UPDATE SET config=excluded.config`,
        [owner, config.id, config],
      );
    });
    res.status(204).end();
  });
  router.get('/memories', async (_req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const owner = libraryOwner(res.locals);
    const active = await playback(db, owner, new Date());
    if (!active.ids.length) {
      res.json(active);
      return;
    }
    const photos: { id: string; taken: string }[] = await db.query(
      `SELECT id, left(photos_capture_key(metadata),10) AS taken FROM ${active.special ? 'public.media' : 'media'} WHERE owner_id=$1 AND id=ANY($2::uuid[])`,
      [owner, active.ids],
    );
    const captures = Object.fromEntries(
      photos
        .filter((row) => row.taken)
        .map((row) => {
          const [year, month, day] = row.taken.split('-').map(Number);
          const date = new Date(0);
          date.setUTCFullYear(year ?? 1970, (month ?? 1) - 1, day ?? 1);
          return [
            row.id,
            new Intl.DateTimeFormat('es', {
              year: 'numeric',
              month: month ? 'long' : undefined,
              day: day ? 'numeric' : undefined,
              timeZone: 'UTC',
            }).format(date),
          ];
        }),
    );
    res.json({ ...active, captures });
  });
  router.get('/memories/:show/:id', async (req, res) => {
    const { show, id } = parseInput(
      z.strictObject({ show: z.uuid(), id: z.uuid() }),
      req.params,
    );
    const { size } = parseInput(
      z.strictObject({
        size: z.enum(['thumbnail', 'preview']).default('preview'),
      }),
      req.query,
    );
    res.set('Cache-Control', 'private, no-store');
    const owner = libraryOwner(res.locals);
    const active = await playback(db, owner, new Date());
    const unavailable = () =>
      new HttpError(404, 'MEMORY_UNAVAILABLE', 'Recuerdo no disponible.');
    if (active.special !== show || !active.ids.includes(id))
      throw unavailable();
    await sendDerivative(req, res, storage, owner, id, size, unavailable, db);
  });
}
