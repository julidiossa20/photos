import { z } from 'zod';

const longitude = z.number().min(-180).max(180);
const latitude = z.number().min(-90).max(90);
const bounds = z
  .tuple([longitude, latitude, longitude, latitude])
  .refine(([west, south, east, north]) => west < east && south < north);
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
};
