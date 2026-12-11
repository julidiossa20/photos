import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Request, Response } from 'express';
import { HttpError } from '../../common/errors.js';
import {
  type DerivativeKind,
  readDerivative,
} from '../processing/derivatives.js';
import type { StorageSettings } from '../storage/volume.js';
import { readByteRange } from './range.js';

export async function sendMedia(stream: Readable, response: Response) {
  try {
    await pipeline(stream, response);
  } catch (error) {
    if (
      !response.destroyed ||
      !(error instanceof Error) ||
      !('code' in error) ||
      error.code !== 'ERR_STREAM_PREMATURE_CLOSE'
    )
      throw error;
  }
}

export async function sendDerivative(
  req: Request,
  res: Response,
  storage: StorageSettings,
  owner: string,
  id: string,
  kind: DerivativeKind,
  unavailable: () => HttpError,
) {
  const header =
    kind === 'video' && !req.get('if-range') ? req.get('range') : undefined;
  const derivative = await readDerivative(storage, owner, id, kind, (size) => {
    const range = header ? readByteRange(header, size) : null;
    if (header && !range) {
      res.set('Content-Range', `bytes */${size}`);
      throw new HttpError(
        416,
        'INVALID_RANGE',
        'El rango solicitado no está disponible.',
      );
    }
    return range;
  }).catch((error: unknown) => {
    throw error instanceof HttpError ? error : unavailable();
  });
  const { range, size } = derivative;
  if (kind === 'video') res.set('Accept-Ranges', 'bytes');
  if (range)
    res
      .status(206)
      .set('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
  res
    .type(kind === 'video' ? 'video/mp4' : 'image/jpeg')
    .set('Content-Length', String(range ? range.end - range.start + 1 : size))
    .set('X-Accel-Buffering', 'no');
  if (req.method === 'HEAD') {
    derivative.stream.destroy();
    res.end();
  } else {
    await sendMedia(derivative.stream, res);
  }
}
