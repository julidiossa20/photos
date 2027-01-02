import { join } from 'node:path';
import {
  type DocumentsDependencies,
  detectDocument,
  documentsRoutes,
} from '@photos/documents-api';
import { documentFormatsText } from '@photos/shared';
import type { NextFunction, Request, Response } from 'express';
import type { DataSource } from 'typeorm';
import { HttpError } from '../../common/errors.js';
import type { Config } from '../../config/env.js';
import { csrf, secureTransport } from '../../middlewares/security.js';
import type { AuthService } from '../auth/service.js';
import { authenticate, currentUser } from '../auth/session-middleware.js';
import { currentFamily, familyContext } from '../family/scope.js';
import { listTakeoutInbox, resolveTakeoutSources } from '../imports/inbox.js';
import {
  takeoutInput,
  verifiedTakeoutStream,
} from '../imports/takeout-input.js';
import { StorageError } from '../storage/errors.js';
import { detectMediaFormat } from '../storage/formats.js';
import { openOriginal, withValidatedOriginal } from '../storage/originals.js';
import { enforceSize, readLimits } from '../storage/upload-limits.js';
import {
  checkVolume,
  openRegularFile,
  type StorageSettings,
} from '../storage/volume.js';

export function mountDocuments(
  scoped: DataSource,
  db: DataSource,
  auth: AuthService,
  config: Config,
  storage?: StorageSettings,
) {
  if (!storage)
    return (_req: Request, _res: Response, next: NextFunction) =>
      next(
        new HttpError(
          503,
          'MEDIA_NOT_CONFIGURED',
          'El almacenamiento de Documentos no está disponible.',
        ),
      );
  return [
    secureTransport(config),
    (req: Request, res: Response, next: NextFunction) => {
      // Bearer requests (Android and Private Server imports) never use cookies,
      // so CSRF only applies to cookie sessions, as in Photos.
      if (
        req.method !== 'GET' &&
        req.method !== 'HEAD' &&
        req.get('authorization') === undefined
      )
        return csrf(config)(req, res, next);
      next();
    },
    authenticate(auth),
    familyContext(db, 'documents'),
    documentsRoutes(documentsDependencies(scoped, db, config, storage)),
  ];
}

/** Dependencies shared by the Documents routes and resumable upload sessions. */
export function documentsDependencies(
  scoped: DataSource,
  db: DataSource,
  config: Config,
  storage: StorageSettings,
): DocumentsDependencies {
  const maxBytes = Math.min(storage.maxBytes, config.DOCUMENT_MAX_BYTES);
  return {
    db: scoped,
    scope() {
      const scope = currentFamily();
      if (!scope)
        throw new HttpError(
          403,
          'FAMILY_ACCESS_DENIED',
          'Tu cuenta no tiene acceso a la biblioteca.',
        );
      return scope;
    },
    error: (status, code, message, issues) =>
      new HttpError(status, code, message, issues),
    maxBytes,
    quotaBytes: storage.quotaBytes,
    async stage(scope, name, input, length, signal, use) {
      try {
        enforceSize(length, (await readLimits(db)).documents, 'El documento');
        return await withValidatedOriginal(
          { ...storage, maxBytes },
          { libraryId: scope.owner, input, expectedBytes: length, signal },
          async (handle, size, path) => {
            try {
              return await detectDocument(
                name,
                handle,
                size,
                path,
                detectMediaFormat,
              );
            } catch {
              throw new StorageError('INVALID_MEDIA');
            }
          },
          use,
        );
      } catch (failure) {
        if (!(failure instanceof StorageError)) throw failure;
        if (failure.code === 'INVALID_MEDIA')
          throw new HttpError(
            422,
            'INVALID_DOCUMENT',
            `El archivo está dañado o su contenido no coincide con su extensión. Puedes subir ${documentFormatsText}.`,
          );
        if (failure.code === 'MEDIA_TOO_LARGE')
          throw new HttpError(413, failure.code, failure.message);
        if (failure.code === 'STORAGE_FULL')
          throw new HttpError(507, failure.code, failure.message);
        throw new HttpError(
          503,
          failure.code,
          'No pudimos guardar el archivo. Vuelve a intentarlo.',
        );
      }
    },
    async original(owner, sha256) {
      try {
        return await openOriginal(storage, owner, sha256);
      } catch {
        throw new HttpError(
          503,
          'DOCUMENT_ORIGINAL_MISSING',
          'El original no está disponible.',
        );
      }
    },
    localImport: {
      allowed() {
        const scope = currentFamily();
        return Boolean(
          config.TAKEOUT_INBOX &&
            scope?.role === 'administrator' &&
            scope.actor === scope.authenticated &&
            config.TAKEOUT_INBOX_OWNER ===
              currentUser(scope.locals).email.toLowerCase(),
        );
      },
      list: () => listTakeoutInbox(config.TAKEOUT_INBOX as string),
      async resolve(ids) {
        const root = config.TAKEOUT_INBOX as string;
        const names = new Map(
          (await listTakeoutInbox(root)).map((item) => [item.id, item.name]),
        );
        const paths = await resolveTakeoutSources(root, ids);
        return paths.map((path, index) => ({
          name: names.get(ids[index] as string) as string,
          async *entries() {
            for await (const entry of takeoutInput(path))
              yield {
                path: entry.path,
                size: entry.size,
                identity: `${entry.identity ?? ''}:${entry.crc ?? ''}:${entry.size}`,
                open: () => verifiedTakeoutStream(entry),
              };
          },
        }));
      },
    },
    async page(owner, id, page) {
      try {
        const device = await checkVolume(storage);
        const { handle } = await openRegularFile(
          join(storage.root, 'document-previews', owner, id, `${page}.png`),
          device,
        );
        return handle.createReadStream();
      } catch {
        throw new HttpError(
          404,
          'DOCUMENT_PREVIEW_MISSING',
          'La vista previa todavía no está disponible.',
        );
      }
    },
  };
}
