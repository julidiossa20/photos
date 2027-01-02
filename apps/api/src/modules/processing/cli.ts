import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { readConfig } from '../../config/env.js';
import { makeDataSource } from '../../database/data-source.js';
import { processDocuments } from '../documents/processing.js';
import {
  expireStagedArchive,
  processArchiveAnalysis,
} from '../imports/archive-analysis.js';
import { processNextGeocode } from '../media/geocoding.js';
import { storageSettings } from '../storage/settings.js';
import { expireUploadSessions } from '../uploads/service.js';
import { processNext } from './worker.js';

try {
  const [command, ...args] = process.argv.slice(2);
  const config = readConfig();
  const storage = storageSettings(config);
  if (!storage) throw new Error('Configura el volumen multimedia.');
  const db = await makeDataSource(config).initialize();
  const spool = process.env.DOCUMENT_JOBS_ROOT;
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    if (command === 'once' && args.length === 0) {
      console.log(
        (await processNext(db, storage)) ?? 'Sin trabajos pendientes.',
      );
      await processArchiveAnalysis(db, storage);
      await expireStagedArchive(db, storage);
      await expireUploadSessions(db, storage);
      await processNextGeocode(db, config.PHOTOS_PHOTON_URL);
      if (spool) await processDocuments(db, storage, spool);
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
      workers.push(
        (async () => {
          while (!controller.signal.aborted) {
            try {
              if (await processArchiveAnalysis(db, storage)) continue;
              await expireStagedArchive(db, storage);
            } catch {
              console.error(
                'El análisis de importaciones se volverá a intentar.',
              );
            }
            await delay(1500, undefined, { signal: controller.signal }).catch(
              () => undefined,
            );
          }
        })(),
      );
      workers.push(
        (async () => {
          while (!controller.signal.aborted) {
            try {
              await expireUploadSessions(db, storage);
            } catch {
              console.error(
                'La limpieza de cargas reanudables se volverá a intentar.',
              );
            }
            await delay(60_000, undefined, {
              signal: controller.signal,
            }).catch(() => undefined);
          }
        })(),
      );
      if (spool)
        workers.push(
          (async () => {
            while (!controller.signal.aborted) {
              try {
                await processDocuments(db, storage, spool);
              } catch {
                console.error('No se pudo sincronizar la cola de Documentos.');
              }
              await delay(2000, undefined, { signal: controller.signal }).catch(
                () => undefined,
              );
            }
          })(),
        );
      try {
        await Promise.all(workers);
      } finally {
        controller.abort();
        await Promise.allSettled(workers);
      }
    } else if (command === 'retry-documents' && args.length === 1) {
      const owner = z.uuid().parse(args[0]);
      const [result] = await db.query(
        `WITH updated AS (
          UPDATE public.document_processing job
          SET status='pending',page_count=NULL,content='',ticket=NULL,queued_at=NULL
          FROM public.documents item WHERE item.id=job.document_id AND item.owner_id=$1
            AND item.trashed_at IS NULL AND item.state<>'rejected' AND job.status IN ('ready','failed')
          RETURNING job.document_id
        ) SELECT count(*)::integer AS count FROM updated`,
        [owner],
      );
      console.log(JSON.stringify({ queued: result.count }));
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
} catch (error) {
  if (
    error instanceof Error &&
    'code' in error &&
    error.code === '42501' &&
    error.message.includes('similarity_queue')
  )
    console.error(
      'PostgreSQL 42501: permission denied for table similarity_queue. Revisa los permisos de la cola de similitud.',
    );
  else
    console.error(
      'Comprueba PostgreSQL y el volumen. Usa processing once, watch [1-4], retry <biblioteca> <id> o retry-documents <biblioteca>.',
    );
  process.exitCode = 1;
}
