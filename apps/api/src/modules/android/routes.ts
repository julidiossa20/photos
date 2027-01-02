import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { type Request, type RequestHandler, Router } from 'express';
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
import {
  type DeclaredFields,
  declaredFieldsSchema,
  readReleaseManifest,
} from './validation.js';

const notFound = () =>
  new HttpError(
    404,
    'ANDROID_RELEASE_NOT_FOUND',
    'Todavía no hay ninguna versión de Android publicada.',
  );

const singleFields = [
  'applicationId',
  'versionName',
  'versionCode',
  'minSupportedVersionCode',
  'minAndroidSdk',
  'gitRevision',
  'signerSha256',
  'sha256',
  'sizeBytes',
] as const;
const maxManifestBytes = 64 * 1024;

const tooLarge = () =>
  new HttpError(
    413,
    'ANDROID_APK_TOO_LARGE',
    'El APK supera el límite de 200 MiB.',
  );
const invalidForm = (message: string) =>
  new HttpError(400, 'INVALID_INPUT', message);

export interface ReleaseForm {
  apk: string;
  declared: DeclaredFields;
  confirm: boolean;
}

/**
 * Receives `apk` (required) and the generated release manifest (`manifest`, as
 * a file or a text field) into `.staging`. Explicit fields override the
 * manifest. Every staged file is removed when `work` ends.
 */
export async function withReleaseForm(
  req: Request,
  releases: AndroidReleases,
  work: (form: ReleaseForm) => Promise<void>,
) {
  if (!req.is('multipart/form-data'))
    throw new HttpError(
      415,
      'INVALID_CONTENT_TYPE',
      'Envía el APK como multipart/form-data.',
    );
  const length = Number(req.get('content-length'));
  if (Number.isSafeInteger(length) && length > maxApkBytes + 2 * 1024 ** 2)
    throw tooLarge();
  const directory = await releases.prepareUpload();
  const staged: string[] = [];
  const form = formidable({
    uploadDir: directory,
    filename: () => {
      const name = `${randomUUID()}.part`;
      staged.push(name);
      return name;
    },
    maxFiles: 2,
    maxFileSize: maxApkBytes,
    maxTotalFileSize: maxApkBytes + maxManifestBytes,
    maxFields: 60,
    maxFieldsSize: 2 * maxManifestBytes,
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
        throw tooLarge();
      throw invalidForm('No se pudo leer el formulario de publicación.');
    });
    const apk = files.apk?.[0];
    const manifestFile = files.manifest;
    if (
      !apk ||
      files.apk?.length !== 1 ||
      (manifestFile && manifestFile.length !== 1) ||
      Object.keys(files).some((name) => name !== 'apk' && name !== 'manifest')
    )
      throw invalidForm(
        'Adjunta un único APK en el campo apk y, si quieres, su manifiesto en manifest.',
      );
    const manifestTexts = [
      ...(fields.manifest ?? []),
      ...(manifestFile?.[0] && manifestFile[0].size <= maxManifestBytes
        ? [await readFile(manifestFile[0].filepath, 'utf8')]
        : []),
    ];
    if (
      manifestTexts.length > 1 ||
      (manifestFile?.[0]?.size ?? 0) > maxManifestBytes
    )
      throw invalidForm('Adjunta un único manifiesto de hasta 64 KiB.');
    const input: Record<string, unknown> = {};
    if (manifestTexts[0] !== undefined) {
      const manifest = readReleaseManifest(
        manifestTexts[0].replace(/^\uFEFF/, ''),
      );
      if (!manifest)
        throw invalidForm('El manifiesto de publicación no es un JSON válido.');
      Object.assign(input, manifest);
    }
    let confirm = false;
    for (const [name, values] of Object.entries(fields)) {
      if (name === 'manifest') continue;
      if (name === 'releaseNotes') {
        input.releaseNotes = values ?? [];
        continue;
      }
      if (
        (name !== 'confirm' &&
          !singleFields.includes(name as (typeof singleFields)[number])) ||
        values?.length !== 1
      )
        throw invalidForm(`El campo ${name} no es válido.`);
      if (name === 'confirm') confirm = values[0] === 'true';
      else if (values[0] !== '') input[name] = values[0];
    }
    await work({
      apk: apk.filepath,
      declared: parseInput(declaredFieldsSchema, input),
      confirm,
    });
  } finally {
    await Promise.all(
      staged.map((name) => rm(join(directory, name), { force: true })),
    );
  }
}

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

  router.get('/releases', ...administrator, async (_req, res) => {
    res.json(await releases.list());
  });

  router.post('/releases/verify', ...administrator, async (req, res) => {
    await releases.cleanup().catch(() => undefined);
    await withReleaseForm(req, releases, async (form) => {
      res.json(await releases.verify(form.apk, form.declared));
    });
  });

  router.post('/releases', ...administrator, async (req, res) => {
    await withReleaseForm(req, releases, async (form) => {
      if (!form.confirm)
        throw new HttpError(
          400,
          'CONFIRMATION_REQUIRED',
          'Confirma la publicación después de revisar la verificación.',
        );
      const manifest = await releases.publish(form.apk, form.declared, true);
      res.status(201).json(manifest);
    });
  });

  router.delete('/releases/previous', ...administrator, async (_req, res) => {
    const removed = await releases.retirePrevious();
    res.json({ removed });
  });

  return router;
}
