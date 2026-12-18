import {
  distanceInMeters,
  gpsFields,
  type MediaMetadata,
} from '@photos/shared';
import { z } from 'zod';

type Fields = Record<string, unknown>;
export type Location = NonNullable<MediaMetadata['location']>;
type Source = Location['source'];
const pointSchema = z.object(gpsFields);

function decimal(value: unknown): number | undefined {
  const parsed =
    typeof value === 'string' && /^[+-]?\d+(?:\.\d+)?$/.test(value.trim())
      ? Number(value)
      : value;
  return typeof parsed === 'number' && Number.isFinite(parsed)
    ? parsed
    : undefined;
}

function sexagesimal(degrees: number, minutes: number, seconds: number) {
  if (minutes < 0 || minutes >= 60 || seconds < 0 || seconds >= 60) return;
  return (
    Math.sign(degrees || 1) *
    (Math.abs(degrees) + minutes / 60 + seconds / 3600)
  );
}

function hemisphere(
  value: unknown,
  ref: unknown,
  positive: string,
  negative: string,
) {
  const dms =
    typeof value === 'string'
      ? /^([+-]?\d+)\s+(\d+)\s+(\d+(?:\.\d+)?)$/.exec(value.trim())
      : null;
  const degrees = dms
    ? sexagesimal(Number(dms[1]), Number(dms[2]), Number(dms[3]))
    : decimal(value);
  if (degrees === undefined) return;
  if (ref === positive || ref === negative)
    return ref === negative ? -Math.abs(degrees) : Math.abs(degrees);
  return ref === undefined && degrees === 0 ? 0 : undefined;
}

function isoPart(value: string, degreeDigits: number) {
  const digits = value.split('.')[0]?.length ?? 0;
  if (digits <= degreeDigits) return decimal(value);
  if (digits !== degreeDigits + 2 && digits !== degreeDigits + 4) return;
  return sexagesimal(
    Number(value.slice(0, degreeDigits)),
    Number(
      value.slice(
        degreeDigits,
        digits === degreeDigits + 2 ? undefined : degreeDigits + 2,
      ),
    ),
    digits === degreeDigits + 4 ? Number(value.slice(degreeDigits + 2)) : 0,
  );
}

function iso6709(value: unknown) {
  if (typeof value !== 'string') return {};
  const match =
    /^([+-])(\d+(?:\.\d+)?)([+-])(\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)?(?:CRSWGS_?84)?\/?$/.exec(
      value.trim(),
    );
  if (!match?.[2] || !match[4]) return {};
  const latitude = isoPart(match[2], 2);
  const longitude = isoPart(match[4], 3);
  return {
    latitude:
      latitude === undefined
        ? undefined
        : latitude * (match[1] === '-' ? -1 : 1),
    longitude:
      longitude === undefined
        ? undefined
        : longitude * (match[3] === '-' ? -1 : 1),
    altitude: match[5],
  };
}

const priority: Source[] = [
  'user',
  'exif',
  'quicktime',
  'takeout.geoDataExif',
  'takeout.geoData',
];
export function selectLocation(values: Location[]) {
  return (
    priority
      .map((source) => values.find((value) => value.source === source))
      .find((value) => value !== undefined) ?? null
  );
}

export function locationsConflict(values: Location[]) {
  return values.some((value, i) =>
    values
      .slice(i + 1)
      .some(
        (other) =>
          distanceInMeters(value, other) > 1 ||
          (value.altitude !== null &&
            other.altitude !== null &&
            Math.abs(value.altitude - other.altitude) > 1),
      ),
  );
}

export function extractLocations(
  exif: Fields,
  containers: Fields[],
  google: Fields,
  edit?: Omit<Location, 'source'>,
) {
  const values: Location[] = [];
  const invalid = new Set<Source>();
  const add = (
    value: Fields,
    source: Source,
    supplied: boolean,
    zeroPlaceholder = false,
  ) => {
    if (!supplied) return;
    const latitude = decimal(value.latitude);
    const longitude = decimal(value.longitude);
    const altitude = decimal(value.altitude) ?? null;
    if (
      zeroPlaceholder &&
      latitude === 0 &&
      longitude === 0 &&
      [
        altitude,
        decimal(value.latitudeSpan),
        decimal(value.longitudeSpan),
      ].every((part) => !part)
    )
      return;
    const checked = pointSchema.safeParse({ latitude, longitude, altitude });
    if (!checked.success) {
      invalid.add(source);
      return;
    }
    const candidate = { ...checked.data, source };
    if (
      !values.some(
        (existing) =>
          existing.source === source &&
          existing.latitude === candidate.latitude &&
          existing.longitude === candidate.longitude &&
          existing.altitude === candidate.altitude,
      )
    )
      values.push(candidate);
  };
  if (edit) add(edit, 'user', true);
  const rawLat = exif['GPS:GPSLatitude'];
  const rawLon = exif['GPS:GPSLongitude'];
  const datum = exif['GPS:GPSMapDatum'];
  if (rawLat !== undefined || rawLon !== undefined) {
    const acceptedDatum =
      datum === undefined ||
      (typeof datum === 'string' && /^WGS[ -]?84$/i.test(datum.trim()));
    add(
      acceptedDatum
        ? {
            latitude: hemisphere(rawLat, exif['GPS:GPSLatitudeRef'], 'N', 'S'),
            longitude: hemisphere(
              rawLon,
              exif['GPS:GPSLongitudeRef'],
              'E',
              'W',
            ),
            altitude:
              exif['GPS:GPSAltitudeRef'] === 1
                ? -(decimal(exif['GPS:GPSAltitude']) ?? Number.NaN)
                : exif['GPS:GPSAltitude'],
          }
        : {},
      'exif',
      true,
    );
  } else if (
    !containers.length &&
    (exif['Composite:GPSLatitude'] !== undefined ||
      exif['Composite:GPSLongitude'] !== undefined)
  ) {
    add(
      {
        latitude: exif['Composite:GPSLatitude'],
        longitude: exif['Composite:GPSLongitude'],
        altitude: exif['Composite:GPSAltitude'],
      },
      'exif',
      true,
    );
  }
  for (const key of [
    'Keys:GPSCoordinates',
    'UserData:GPSCoordinates',
    'ItemList:GPSCoordinates',
  ]) {
    const raw = exif[key];
    if (typeof raw !== 'string') continue;
    // ExifTool -n emits degrees as a space-separated latitude/longitude pair or triple.
    const [latitude, longitude, altitude, extra] = raw.trim().split(/\s+/);
    add(
      extra === undefined ? { latitude, longitude, altitude } : {},
      'quicktime',
      true,
    );
  }
  for (const tags of containers) {
    for (const key of [
      'com.apple.quicktime.location.ISO6709',
      'location',
      'location-eng',
    ]) {
      if (tags[key] !== undefined) add(iso6709(tags[key]), 'quicktime', true);
    }
  }
  for (const key of ['geoDataExif', 'geoData'] as const) {
    const value = google[key];
    if (value !== undefined && value !== null)
      add(
        typeof value === 'object' && !Array.isArray(value)
          ? (value as Fields)
          : {},
        `takeout.${key}`,
        true,
        true,
      );
  }
  return { values, invalid: [...invalid] };
}
