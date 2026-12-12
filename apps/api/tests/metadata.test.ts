import { describe, expect, it } from 'vitest';
import { embeddedCapture, unixSeconds } from '../src/modules/metadata/dates.js';
import { readExtractorJson } from '../src/modules/metadata/extract.js';
import { normalizeMetadata } from '../src/modules/metadata/normalize.js';

const photo = {
  originalName: 'fixture.jpg',
  mime: 'image/jpeg',
  size: 128,
} as const;

describe('metadatos normalizados', () => {
  it('conserva una hora local y solo calcula el instante con desplazamiento explícito', () => {
    expect(embeddedCapture('2025:01:02 11:22:33', 'exif')).toEqual({
      instant: null,
      localTime: '2025-01-02T11:22:33',
      offsetMinutes: null,
      source: 'exif',
    });
    expect(
      embeddedCapture('2025:01:02 11:22:33', 'exif', '-05:00', '42'),
    ).toMatchObject({
      instant: '2025-01-02T16:22:33.420Z',
      offsetMinutes: -300,
    });
    expect(embeddedCapture('2025:02:30 11:22:33', 'exif')).toBeNull();
    expect(
      embeddedCapture('2025:01:02 11:22:33', 'exif', '+99:90')?.instant,
    ).toBeNull();
    expect(unixSeconds('invalid')).toBeNull();
  });

  it('resuelve conflictos por procedencia y conserva coordenadas individuales iguales a cero', () => {
    const metadata = normalizeMetadata({
      ...photo,
      exif: {
        'ExifIFD:DateTimeOriginal': '2025:01:02 11:22:33',
        'ExifIFD:OffsetTimeOriginal': '-05:00',
        'Composite:GPSLatitude': 1,
        'Composite:GPSLongitude': 2,
        'IFD0:Orientation': 0,
        'IPTC:Caption-Abstract': 'Texto embebido',
      },
      takeout: {
        photoTakenTime: { timestamp: '1736942400' },
        creationTime: { timestamp: '1737042400' },
        geoData: { latitude: 0, longitude: 2 },
        geoDataExif: { latitude: 0, longitude: 0, altitude: 0 },
        description: 'Texto de origen',
        archived: true,
      },
    });
    expect(metadata).toMatchObject({
      schemaVersion: 1,
      archived: true,
      orientation: null,
      capturedAt: { source: 'takeout.photoTakenTime' },
      location: { latitude: 1, longitude: 2, source: 'exif' },
      description: { text: 'Texto de origen', source: 'takeout.description' },
      conflicts: ['capturedAt', 'location', 'description'],
    });
    expect(metadata.candidates.location).toHaveLength(2);
    expect(metadata.candidates.capturedAt).toHaveLength(2);
  });

  it('conserva signos, grados sexagesimales, cero explícito y candidatos Takeout', () => {
    const data = normalizeMetadata({
      ...photo,
      exif: {
        'GPS:GPSLatitude': '33 51 24.12',
        'GPS:GPSLatitudeRef': 'S',
        'GPS:GPSLongitude': 151.2130174,
        'GPS:GPSLongitudeRef': 'E',
      },
      takeout: {
        geoData: { latitude: 48.8566, longitude: 2.3522 },
        geoDataExif: { latitude: 40.416775, longitude: -3.70379 },
      },
    });
    expect(data.location?.latitude).toBeCloseTo(-33.8567, 9);
    expect(data.location?.longitude).toBe(151.2130174);
    expect(data.candidates.location.map(({ source }) => source)).toEqual([
      'exif',
      'takeout.geoDataExif',
      'takeout.geoData',
    ]);
    expect(data.conflicts).toContain('location');
    expect(
      normalizeMetadata({
        ...photo,
        exif: { 'Composite:GPSLatitude': 0, 'Composite:GPSLongitude': 0 },
        takeout: { geoData: { latitude: 0, longitude: 0, altitude: 0 } },
      }).location,
    ).toMatchObject({ latitude: 0, longitude: 0, source: 'exif' });
    expect(
      normalizeMetadata({
        ...photo,
        exif: {
          'GPS:GPSLatitude': 91,
          'GPS:GPSLatitudeRef': 'N',
          'GPS:GPSLongitude': 16,
          'GPS:GPSLongitudeRef': 'W',
        },
      }),
    ).toMatchObject({ location: null, invalidLocationSources: ['exif'] });
    expect(
      normalizeMetadata({
        ...photo,
        takeout: { geoData: { latitude: 0, longitude: 0 } },
      }).location,
    ).toBeNull();
  });

  it('lee ISO 6709 sin invertir los ejes', () => {
    const metadata = normalizeMetadata({
      ...photo,
      mime: 'video/mp4',
      probe: {
        format: {
          tags: {
            'com.apple.quicktime.location.ISO6709': '-335124.12+1511246.8+3/',
          },
        },
      },
    });
    expect(metadata.location?.latitude).toBeCloseTo(-33.8567, 9);
    expect(metadata.location?.longitude).toBeCloseTo(151.213, 9);
    expect(metadata.location).toMatchObject({
      source: 'quicktime',
      altitude: 3,
    });
  });

  it('mantiene una corrección local y distingue la fecha de origen de la captura', () => {
    const metadata = normalizeMetadata({
      ...photo,
      takeout: { photoTakenTime: { timestamp: '1736942400' } },
      edits: {
        capture: {
          localTime: '2025-01-01T10:00:00',
          instant: null,
          offsetMinutes: null,
        },
      },
    });
    expect(metadata.capturedAt).toMatchObject({
      source: 'user',
      instant: null,
    });
    const loose = normalizeMetadata({
      originalName: 'image.png',
      mime: 'image/png',
      size: 123,
      takeout: { creationTime: { timestamp: '1736942400' } },
    });
    expect(loose.capturedAt).toBeNull();
    expect(loose.sourceCreatedAt).toBe('2025-01-15T12:00:00.000Z');
  });
});

describe('ejecución del extractor', () => {
  it.each([
    ['process.stdout.write("not JSON")', 'EXTRACTOR_OUTPUT'],
    ['process.stdout.write("x".repeat(3_000_000))', 'EXTRACTOR_OUTPUT'],
    ['process.exit(2)', 'EXTRACTOR_FAILED'],
  ])('limita o rechaza resultados no válidos', async (script, code) => {
    await expect(
      readExtractorJson(process.execPath, ['-e', script]),
    ).rejects.toMatchObject({ code });
  });

  it('interrumpe un extractor que supera el tiempo permitido', async () => {
    await expect(
      readExtractorJson(
        process.execPath,
        ['-e', 'setInterval(() => {}, 1000)'],
        100,
      ),
    ).rejects.toMatchObject({ code: 'EXTRACTOR_TIMEOUT' });
  });
});
