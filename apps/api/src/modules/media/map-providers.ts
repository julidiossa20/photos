import type { PlaceMatch } from '@photos/shared';
import { z } from 'zod';
import { HttpError } from '../../common/errors.js';

const tileOrigin = 'https://tiles.openfreemap.org';
const assets = [
  /^\/styles\/(liberty|positron|dark)$/,
  /^\/planet$/,
  /^\/planet\/\d{8}_\d{6}_pt\/\d{1,2}\/\d{1,8}\/\d{1,8}\.pbf$/,
  /^\/natural_earth\/ne2sr\/\d{1,2}\/\d{1,8}\/\d{1,8}\.png$/,
  /^\/sprites\/[a-z\d_-]+\/[a-z\d_-]+(?:@2x)?\.(?:png|json)$/i,
  /^\/fonts\/[\p{L}\d ,_-]+\/\d+-\d+\.pbf$/u,
];

export function providerUnavailable() {
  return new HttpError(
    503,
    'MAP_PROVIDER_UNAVAILABLE',
    'El servicio de mapas no está disponible en este momento.',
  );
}

async function download(url: URL, max: number) {
  const response = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
    headers: { 'User-Agent': 'Photos (interactive family library)' },
  }).catch(() => undefined);
  if (!response?.ok || !response.body) throw providerUnavailable();
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return Buffer.concat(chunks, total);
      total += value.byteLength;
      if (total > max) throw providerUnavailable();
      chunks.push(value);
    }
  } catch {
    await reader.cancel().catch(() => undefined);
    throw providerUnavailable();
  } finally {
    reader.releaseLock();
  }
}

export async function openFreeMapAsset(asset: string) {
  if (!assets.some((pattern) => pattern.test(asset)))
    throw new HttpError(
      404,
      'MAP_ASSET_NOT_FOUND',
      'No se encontró el recurso cartográfico.',
    );
  const type = asset.endsWith('.png')
    ? 'image/png'
    : asset.endsWith('.pbf')
      ? 'application/x-protobuf'
      : 'application/json';
  return {
    type,
    bytes: await download(new URL(asset, tileOrigin), 8 * 1024 * 1024),
  };
}

const shortText = z.string().max(512).nullish();
const photonResult = z.object({
  features: z
    .array(
      z.object({
        geometry: z.object({
          coordinates: z.tuple([
            z.number().min(-180).max(180),
            z.number().min(-90).max(90),
          ]),
        }),
        properties: z.object({
          name: shortText,
          country: shortText,
          countrycode: shortText,
          state: shortText,
          county: shortText,
          city: shortText,
          district: shortText,
          locality: shortText,
          street: shortText,
          housenumber: shortText,
          type: shortText,
        }),
      }),
    )
    .max(20),
});

export async function askPhoton(
  origin: string,
  input: { query: string } | { latitude: number; longitude: number },
): Promise<PlaceMatch[]> {
  const forward = 'query' in input;
  const url = new URL(forward ? '/api' : '/reverse', origin);
  url.searchParams.set('lang', 'es');
  url.searchParams.set('limit', forward ? '8' : '1');
  if (forward) url.searchParams.set('q', input.query);
  else {
    url.searchParams.set('lat', String(input.latitude));
    url.searchParams.set('lon', String(input.longitude));
  }
  const bytes = await download(url, 512 * 1024);
  let result: z.infer<typeof photonResult>;
  try {
    result = photonResult.parse(JSON.parse(bytes.toString('utf8')));
  } catch {
    throw providerUnavailable();
  }
  return result.features.map(({ geometry, properties: p }) => ({
    longitude: geometry.coordinates[0],
    latitude: geometry.coordinates[1],
    label: {
      name: p.name ?? null,
      country: p.country ?? null,
      countryCode: p.countrycode ?? null,
      region: p.state ?? null,
      province: p.county ?? null,
      municipality: p.city ?? null,
      locality: p.locality ?? p.district ?? null,
      street: p.street ?? null,
      houseNumber: p.housenumber ?? null,
      precision: p.type ?? null,
      source: 'photon',
      resolvedAt: new Date().toISOString(),
    },
  }));
}
