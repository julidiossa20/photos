import {
  type MediaMetadata,
  type MediaMime,
  mediaMetadataSchema,
} from '@photos/shared';
import { embeddedCapture, unixSeconds } from './dates.js';

type Fields = Record<string, unknown>;
type Capture = NonNullable<MediaMetadata['capturedAt']>;
export function selectCapture(candidates: Capture[]) {
  return (
    candidates.find((candidate) => candidate.source === 'user') ??
    candidates.find((candidate) => candidate.instant !== null) ??
    candidates.find((candidate) => candidate.source !== 'quicktime') ??
    null
  );
}
type Location = NonNullable<MediaMetadata['location']>;
type Description = NonNullable<MediaMetadata['description']>;

const fields = (value: unknown): Fields =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Fields)
    : {};
const text = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim() : null;
const number = (value: unknown) => {
  const parsed =
    typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value)
      ? Number(value)
      : value;
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : null;
};
const dimension = (value: unknown) => {
  const size = number(value);
  return size !== null && Number.isSafeInteger(size) && size > 0 ? size : null;
};
const present = <T>(value: T | null): value is T => value !== null;

function location(
  value: unknown,
  source: Location['source'],
  zeroMeansMissing = false,
): Location | null {
  const data = fields(value);
  const latitude = number(data.latitude);
  const longitude = number(data.longitude);
  const altitude = number(data.altitude);
  if (
    latitude === null ||
    Math.abs(latitude) > 90 ||
    longitude === null ||
    Math.abs(longitude) > 180
  )
    return null;
  if (
    zeroMeansMissing &&
    latitude === 0 &&
    longitude === 0 &&
    [altitude, number(data.latitudeSpan), number(data.longitudeSpan)].every(
      (part) => part === null || part === 0,
    )
  )
    return null;
  return { latitude, longitude, altitude, source };
}

function describe(
  value: unknown,
  source: Description['source'],
): Description | null {
  const description = text(value);
  return description ? { text: description, source } : null;
}

function frameRate(value: unknown) {
  const [numerator, denominator] = text(value)?.split('/') ?? [];
  const result = Number(numerator) / Number(denominator);
  return Number.isFinite(result) && result > 0 ? result : null;
}

function videoLocation(tags: Fields) {
  const value = text(
    tags.location ?? tags['com.apple.quicktime.location.ISO6709'],
  );
  const match =
    /^([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)?\/?$/.exec(
      value ?? '',
    );
  return match
    ? location(
        {
          latitude: match[1]?.replace(/^\+/, ''),
          longitude: match[2]?.replace(/^\+/, ''),
          altitude: match[3]?.replace(/^\+/, ''),
        },
        'quicktime',
      )
    : null;
}

type MetadataInput = {
  originalName: string;
  mime: MediaMime;
  size: number;
  exif?: Fields;
  probe?: Fields;
  takeout?: unknown;
  identity?: Pick<MediaMetadata, 'id' | 'sha256' | 'importedAt' | 'modifiedAt'>;
  edits?: {
    capture?: Omit<Capture, 'source'>;
    location?: Omit<Location, 'source'>;
    description?: string;
  };
};

export function normalizeMetadata({
  originalName,
  mime,
  size,
  exif = {},
  probe = {},
  takeout,
  identity,
  edits,
}: MetadataInput): MediaMetadata {
  const google = fields(takeout);
  const device = fields(
    fields(google.googlePhotosOrigin).mobileUpload,
  ).deviceType;
  const tracks = Array.isArray(probe.streams) ? probe.streams.map(fields) : [];
  const videoTrack = tracks.find(
    (track) =>
      track.codec_type === 'video' &&
      fields(track.disposition).attached_pic !== 1,
  );
  const container = fields(probe.format);
  const tags = fields(container.tags);
  const googleCapture = unixSeconds(fields(google.photoTakenTime).timestamp);
  const capturedAt = [
    edits?.capture ? ({ ...edits.capture, source: 'user' } as const) : null,
    googleCapture
      ? ({
          instant: googleCapture,
          localTime: null,
          offsetMinutes: null,
          source: 'takeout.photoTakenTime',
        } as const)
      : null,
    embeddedCapture(
      exif['ExifIFD:DateTimeOriginal'],
      'exif',
      exif['ExifIFD:OffsetTimeOriginal'],
      exif['ExifIFD:SubSecTimeOriginal'],
    ),
    embeddedCapture(exif['XMP-exif:DateTimeOriginal'], 'xmp'),
    // Container dates are candidates only when the offset is explicit.
    embeddedCapture(tags.creation_time, 'quicktime'),
  ].filter(present);
  const locations = [
    location(edits?.location, 'user'),
    location(google.geoData, 'takeout.geoData', true),
    location(google.geoDataExif, 'takeout.geoDataExif', true),
    location(
      {
        latitude: exif['Composite:GPSLatitude'],
        longitude: exif['Composite:GPSLongitude'],
        altitude: exif['Composite:GPSAltitude'],
      },
      'exif',
    ),
    videoLocation(tags),
  ].filter(present);
  const descriptions = [
    describe(edits?.description, 'user'),
    describe(google.description, 'takeout.description'),
    describe(exif['IPTC:Caption-Abstract'], 'iptc'),
    describe(exif['XMP-dc:Description'], 'xmp'),
  ].filter(present);
  const selectedCapture = selectCapture(capturedAt);
  const selectedLocation = locations[0] ?? null;
  const selectedDescription = descriptions[0] ?? null;
  const conflicts: MediaMetadata['conflicts'] = [];
  const instant = Date.parse(selectedCapture?.instant ?? '');
  if (
    capturedAt.some(
      (entry) => Math.abs(instant - Date.parse(entry.instant ?? '')) > 1000,
    )
  )
    conflicts.push('capturedAt');
  if (
    selectedLocation &&
    locations.some(
      (entry) =>
        Math.abs(entry.latitude - selectedLocation.latitude) > 0.000001 ||
        Math.abs(entry.longitude - selectedLocation.longitude) > 0.000001 ||
        (entry.altitude !== null &&
          selectedLocation.altitude !== null &&
          Math.abs(entry.altitude - selectedLocation.altitude) > 1),
    )
  )
    conflicts.push('location');
  if (
    selectedDescription &&
    descriptions.some((entry) => entry.text !== selectedDescription.text)
  )
    conflicts.push('description');

  const rotation =
    (Array.isArray(videoTrack?.side_data_list)
      ? videoTrack.side_data_list.map(fields)
      : []
    )
      .map((item) => number(item.rotation))
      .find(present) ?? null;
  const duration = number(container.duration) ?? number(videoTrack?.duration);
  const orientation = dimension(exif['IFD0:Orientation']);
  const camera = {
    make: text(exif['IFD0:Make']),
    model: text(exif['IFD0:Model']),
    lens: text(exif['ExifIFD:LensModel']),
    iso: number(exif['ExifIFD:ISO']),
    aperture: number(exif['ExifIFD:FNumber']),
    exposureSeconds: number(exif['ExifIFD:ExposureTime']),
    focalLengthMm: number(exif['ExifIFD:FocalLength']),
  };
  return mediaMetadataSchema.parse({
    schemaVersion: 1,
    originalName,
    id: identity?.id ?? null,
    sha256: identity?.sha256 ?? null,
    importedAt: identity?.importedAt ?? null,
    modifiedAt: identity?.modifiedAt ?? null,
    kind: mime === 'video/mp4' ? 'video' : 'photo',
    mime,
    size,
    title: text(google.title),
    archived: typeof google.archived === 'boolean' ? google.archived : null,
    description: selectedDescription,
    capturedAt: selectedCapture,
    sourceCreatedAt: unixSeconds(fields(google.creationTime).timestamp),
    deviceType:
      device === 'ANDROID_PHONE' || device === 'IOS_PHONE' ? device : null,
    location: selectedLocation,
    width: dimension(
      videoTrack?.width ?? exif['File:ImageWidth'] ?? exif['PNG:ImageWidth'],
    ),
    height: dimension(
      videoTrack?.height ?? exif['File:ImageHeight'] ?? exif['PNG:ImageHeight'],
    ),
    orientation: orientation !== null && orientation <= 8 ? orientation : null,
    camera: Object.values(camera).some(present) ? camera : null,
    video:
      mime === 'video/mp4'
        ? {
            durationSeconds:
              duration !== null && duration >= 0 ? duration : null,
            codec: text(videoTrack?.codec_name),
            framesPerSecond: frameRate(videoTrack?.avg_frame_rate),
            rotationDegrees:
              rotation ?? number(fields(videoTrack?.tags).rotate),
            audio: tracks
              .filter((item) => item.codec_type === 'audio')
              .map((item) => ({
                codec: text(item.codec_name),
                sampleRateHz: dimension(item.sample_rate),
                channels: dimension(item.channels),
              })),
          }
        : null,
    candidates: { capturedAt, location: locations, description: descriptions },
    conflicts,
  });
}
