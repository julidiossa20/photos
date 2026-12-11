import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { readConfig } from '../../config/env.js';
import { makeDataSource } from '../../database/data-source.js';
import { processNextGeocode } from '../media/geocoding.js';
import { storageSettings } from '../storage/settings.js';
import { processNext } from './worker.js';

try {
  const [command, ...args] = process.argv.slice(2);
  const config = readConfig();
  const storage = storageSettings(config);
  if (!storage) throw new Error('Configura el volumen multimedia.');
  const db = await makeDataSource(config).initialize();
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    if (command === 'once' && args.length === 0) {
      console.log(
        (await processNext(db, storage)) ?? 'Sin trabajos pendientes.',
      );
      await processNextGeocode(db, config.PHOTOS_PHOTON_URL);
    } else if (command === 'watch' && args.length <= 1) {
      const concurrency = z.coerce
        .number()
        .int()
        .min(1)
        .max(4)
        .parse(args[0] ?? 1);
      const run = async () => {
        while (!controller.signal.aborted) {
          if (await processNext(db, storage)) continue;
          await delay(2000, undefined, { signal: controller.signal }).catch(
            () => undefined,
          );
        }
      };
      const workers = Array.from({ length: concurrency }, run);
      if (config.PHOTOS_PHOTON_URL) {
        workers.push(
          (async () => {
            while (!controller.signal.aborted) {
              await processNextGeocode(db, config.PHOTOS_PHOTON_URL);
              await delay(4000, undefined, { signal: controller.signal }).catch(
                () => undefined,
              );
            }
          })(),
        );
      }
      try {
        await Promise.all(workers);
      } finally {
        controller.abort();
        await Promise.allSettled(workers);
      }
    } else if (command === 'retry' && args.length === 2) {
      const [ownerId, mediaId] = z.tuple([z.uuid(), z.uuid()]).parse(args);
      const changed = await db.query(
        `WITH updated AS (
        UPDATE processing_jobs SET status = 'pending', attempts = 0, available_at = now(),
          lease_until = NULL, lease_token = NULL
        WHERE owner_id = $1 AND media_id = $2 AND status <> 'running' RETURNING media_id
      ) SELECT count(*)::integer AS count FROM updated`,
        [ownerId, mediaId],
      );
      console.log(JSON.stringify({ queued: changed[0]?.count ?? 0 }));
    } else {
      throw new Error('Comando inválido.');
    }
  } finally {
    controller.abort();
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    await db.destroy();
  }
} catch {
  console.error(
    'Comprueba PostgreSQL y el volumen. Usa processing once, watch [1-4] o retry <propietario> <id>.',
  );
  process.exitCode = 1;
}
