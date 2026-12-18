import { z } from 'zod';
import {
  latitudeSchema as latitude,
  longitudeSchema as longitude,
} from './gps.js';

const bounds = z
  .tuple([longitude, latitude, longitude, latitude])
  .refine(
    ([west, south, east, north]) =>
      west !== east && !(west === 180 && east === -180) && south < north,
  );
export type MediaBounds = z.infer<typeof bounds>;

const coordinate = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
export function parseMediaArea(value: string) {
  const parts = value.split(',');
  if (parts.some((part) => !coordinate.test(part))) return undefined;
  const parsed = bounds.safeParse(parts.map(Number));
  return parsed.success ? parsed.data : undefined;
}

export const mediaAreaSchema = z
  .string()
  .max(120)
  .refine((value) => parseMediaArea(value) !== undefined);

export type PhotoPlace = {
  area: string;
  latitude: number;
  longitude: number;
  count: number;
  sampleId: string;
  coverId: string | null;
  coincident?: boolean;
};
export const gpsAuditKinds = [
  'located',
  'missing',
  'invalid',
  'conflict',
  'manual',
  'pending',
] as const;
export type GpsAuditKind = (typeof gpsAuditKinds)[number];
export type GpsAuditPage = {
  items: {
    id: string;
    title: string;
    ready: boolean;
    statuses: GpsAuditKind[];
  }[];
  next: string | null;
};

export const mapThemes = ['system', 'streets', 'light', 'dark'] as const;
export const mapSettingsSchema = z
  .strictObject({
    tiles: z.enum(['local', 'openfreemap']),
    theme: z.enum(mapThemes),
    allowTiles: z.boolean(),
    geocoder: z.enum(['none', 'photon']),
    allowGeocoding: z.boolean(),
    automatic: z.boolean(),
    recognizeLocal: z.boolean().optional(),
  })
  .refine(({ tiles, allowTiles }) => !allowTiles || tiles === 'openfreemap')
  .refine(
    ({ geocoder, allowGeocoding, automatic }) =>
      (!allowGeocoding || geocoder === 'photon') &&
      (!automatic || allowGeocoding),
  );
export type MapSettings = z.infer<typeof mapSettingsSchema>;
export type MapStatus = MapSettings & {
  recognizeLocal: boolean;
  photonConfigured: boolean;
  backfill: boolean;
};
const text = z.string().max(512).nullable();
export const placeLabelSchema = z.strictObject({
  name: text,
  country: text,
  countryCode: text,
  region: text,
  province: text,
  municipality: text,
  locality: text,
  street: text,
  houseNumber: text,
  precision: text,
  source: z.enum(['photon', 'natural-earth']),
  resolvedAt: z.iso.datetime(),
});
export type PlaceLabel = z.infer<typeof placeLabelSchema>;
export type PlaceMatch = {
  latitude: number;
  longitude: number;
  label: PlaceLabel;
};
