import { z } from 'zod';

// WGS84 decimal degrees. Zero is a valid coordinate.
export const latitudeSchema = z.number().min(-90).max(90);
export const longitudeSchema = z.number().min(-180).max(180);
export const gpsFields = {
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  altitude: z.number().nullable(),
};

export function wrapLongitude(longitude: number) {
  return ((((longitude + 180) % 360) + 360) % 360) - 180;
}

export function distanceInMeters(
  first: { latitude: number; longitude: number },
  second: { latitude: number; longitude: number },
) {
  const radians = Math.PI / 180;
  const a = first.latitude * radians;
  const b = second.latitude * radians;
  const haversine =
    Math.sin((b - a) / 2) ** 2 +
    Math.cos(a) *
      Math.cos(b) *
      Math.sin(((second.longitude - first.longitude) * radians) / 2) ** 2;
  return 12_742_000 * Math.asin(Math.sqrt(Math.min(1, haversine)));
}
