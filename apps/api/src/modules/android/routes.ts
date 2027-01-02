import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { androidReleaseFieldsSchema } from '@photos/shared';
import { type RequestHandler, Router } from 'express';
import formidable from 'formidable';
import { HttpError } from '../../common/errors.js';
import type { Config } from '../../config/env.js';
import { csrf, secureTransport } from '../../middlewares/security.js';
import { parseInput } from '../../middlewares/validation.js';
import type { AuthService } from '../auth/service.js';
import { authenticate, requireRole } from '../auth/session-middleware.js';
import { sendMedia } from '../media/delivery.js';
import { readByteRange } from '../media/range.js';
import { type AndroidReleases, maxApkBytes } from './releases.js';

const notFound = () =>
  new HttpError(
    404,
    'ANDROID_RELEASE_NOT_FOUND',
    'Todavía no hay ninguna versión de Android publicada.',
  );

const singleFields = [
  'versionName',
  'versionCode',
  'minSupportedVersionCode',
  'minAndroidSdk',
  'gitRevision',
  'signerSha256',
  'sha256',
  'sizeBytes',
] as const;

/**
 * Distribution of the signed Android APK. Reading requires a session unless
 * ANDROID_PUBLIC_DOWNLOAD is enabled; publishing is reserved to administrators.
 */
export function androidRoutes(
  auth: AuthService,
  config: Config,
  releases?: AndroidReleases,
) {
  const router = Router();
  router.use(secureTransport(config));
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    if (!releases)
      throw new HttpError(
        503,
        'ANDROID_RELEASES_NOT_CONFIGURED',
        'La distribución de Android no está activada en este servidor.',
      );
    next();
  });
  if (!releases) return router;

  const reader: RequestHandler = config.ANDROID_PUBLIC_DOWNLOAD
    ? (_req, _res, next) => next()
    : authenticate(auth);
  const protectWeb = csrf(config);
  const administrator: RequestHandler[] = [
    authenticate(auth),
    (req, res, next) => {
      if (!req.get('authorization')) return protectWeb(req, res, next);
      next();
    },
    requireRole('ADMIN'),
  ];

  router.get('/release', reader, async (_req, res) => {
    const manifest = await releases.current();
    if (!manifest) throw notFound();
    res.json(manifest);
  });

  router.get('/release/apk', reader, async (req, res) => {
    const manifest = await releases.current();
    if (!manifest) throw notFound();
    const path = releases.apkPath(manifest);
    const size = manifest.sizeBytes;
    const etag = `"${manifest.sha256}"`;
    const ifRange = req.get('if-range');
    const header = !ifRange || ifRange === etag ? req.get('range') : undefined;
    const range = header ? readByteRange(header, size) : null;
    if (header && !range) {
      res.set('Content-Range', `bytes */${size}`);
      throw new HttpError(
        416,
        'INVALID_RANGE',
        'El rango solicitado no está disponible.',
      );
    }
    res
      .type('application/vnd.android.package-archive')
      .set('Accept-Ranges', 'bytes')
      .set('ETag', etag)
      .set(
        'Content-Disposition',
        `attachment; filename="photos-${manifest.versionName}.apk"`,
      )
      .set('X-Content-Type-Options', 'nosniff')
      .set('X-Accel-Buffering', 'no');
    if (!range && req.get('if-none-match') === etag) {
      res.status(304).end();
      return;
    }
    if (range)
      res
        .status(206)
        .set('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
    res.set(
      'Content-Length',
      String(range ? range.end - range.start + 1 : size),
    );
    const stream = createReadStream(
      path,
      range ? { start: range.start, end: range.end } : {},
    );
    await new Promise<void>((resolve, reject) => {
      stream.once('open', () => resolve());
      stream.once('error', reject);
    }).catch((error: unknown) => {
      throw error instanceof Error && 'code' in error && error.code === 'ENOENT'
        ? notFound()
        : error;
    });
    if (req.method === 'HEAD') {
      stream.destroy();
      res.end();
      return;
    }
    await sendMedia(stream, res);
  });

  router.post('/releases', ...administrator, async (req, res) => {
    if (!req.is('multipart/form-data'))
      throw new HttpError(
        415,
        'INVALID_CONTENT_TYPE',
        'Envía el APK como multipart/form-data.',
      );
    const declared = Number(req.get('content-length'));
    if (Number.isSafeInteger(declared) && declared > maxApkBytes + 1024 ** 2)
      throw new HttpError(
        413,
        'ANDROID_APK_TOO_LARGE',
        'El APK supera el límite de 200 MiB.',
      );
    const directory = await releases.prepareUpload();
    const temporary = `.apk-${randomUUID()}.tmp`;
    const form = formidable({
      uploadDir: directory,
      filename: () => temporary,
      maxFiles: 1,
      maxFileSize: maxApkBytes,
      maxTotalFileSize: maxApkBytes,
      maxFields: 60,
      maxFieldsSize: 64 * 1024,
      allowEmptyFiles: false,
    });
    try {
      const [fields, files] = await form.parse(req).catch((error: unknown) => {
        req.resume();
        if (
          error &&
          typeof error === 'object' &&
          'httpCode' in error &&
          error.httpCode === 413
        )
          throw new HttpError(
            413,
            'ANDROID_APK_TOO_LARGE',
            'El APK supera el límite de 200 MiB.',
          );
        throw new HttpError(
          400,
          'INVALID_INPUT',
          'No se pudo leer el formulario de publicación.',
        );
      });
      const apk = files.apk?.[0];
      if (!apk || Object.keys(files).some((name) => name !== 'apk'))
        throw new HttpError(
          400,
          'INVALID_INPUT',
          'Adjunta un único archivo en el campo apk.',
        );
      const input: Record<string, unknown> = {
        releaseNotes: fields.releaseNotes ?? [],
      };
      for (const [name, values] of Object.entries(fields)) {
        if (name === 'releaseNotes') continue;
        if (
          !singleFields.includes(name as (typeof singleFields)[number]) ||
          values?.length !== 1
        )
          throw new HttpError(
            400,
            'INVALID_INPUT',
            `El campo ${name} no es válido.`,
          );
        input[name] = values[0];
      }
      const manifest = await releases.publish(
        apk.filepath,
        parseInput(androidReleaseFieldsSchema, input),
        true,
      );
      res.status(201).json(manifest);
    } finally {
      await rm(join(directory, temporary), { force: true });
    }
  });

  router.delete('/releases/previous', ...administrator, async (_req, res) => {
    const removed = await releases.retirePrevious();
    res.json({ removed });
  });

  return router;
}
