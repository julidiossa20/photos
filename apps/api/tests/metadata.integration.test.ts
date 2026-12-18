import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractMetadata } from '../src/modules/metadata/extract.js';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAANSURBVBhXY2Bg+P8fAAMCAf/Jsq3uAAAAAElFTkSuQmCC',
  'base64',
);

let directory: string;

function ffmpeg(...args: string[]) {
  execFileSync(
    'ffmpeg',
    ['-v', 'error', '-threads', '1', '-filter_threads', '1', ...args],
    { timeout: 10_000 },
  );
}

describe.skipIf(process.env.METADATA_TEST_TOOLS !== '1')(
  'extractores multimedia locales',
  () => {
    beforeAll(async () => {
      directory = await mkdtemp(join(tmpdir(), 'photos-metadata-'));
      await writeFile(join(directory, 'fixture.png'), png);
    });
    afterAll(async () => {
      if (directory) await rm(directory, { recursive: true, force: true });
    });

    it('lee un PNG sin fecha de captura y sin modificar sus bytes', async () => {
      const path = join(directory, 'fixture.png');
      const { metadata, privateTags } = await extractMetadata(path);
      expect(metadata).toMatchObject({
        kind: 'photo',
        width: 1,
        height: 1,
        capturedAt: null,
        location: null,
      });
      expect(privateTags.exif).not.toHaveProperty('SourceFile');
      expect(await readFile(path)).toEqual(png);
    });

    it('extrae EXIF, IPTC y XMP de un JPEG sintético', async () => {
      const output = join(directory, 'fixture.jpg');
      ffmpeg(
        '-f',
        'lavfi',
        '-i',
        'color=blue:s=16x16',
        '-frames:v',
        '1',
        output,
      );
      const empty = await extractMetadata(output);
      expect(empty.metadata.capturedAt).toBeNull();
      execFileSync(
        'exiftool',
        [
          '-overwrite_original',
          '-DateTimeOriginal=2025:01:02 11:22:33',
          '-OffsetTimeOriginal=-05:00',
          '-n',
          '-Orientation=6',
          '-GPSLatitude=0',
          '-GPSLatitudeRef=N',
          '-GPSLongitude=2',
          '-GPSLongitudeRef=E',
          '-Make=Prueba',
          '-Model=Sintetico',
          '-IPTC:Caption-Abstract=Descripcion de prueba',
          '-XMP-dc:Title=Titulo de prueba',
          output,
        ],
        { timeout: 10_000 },
      );
      const before = await readFile(output);
      const extracted = await extractMetadata(output);
      expect(extracted.metadata).toMatchObject({
        width: 16,
        height: 16,
        orientation: 6,
        capturedAt: {
          instant: '2025-01-02T16:22:33.000Z',
          offsetMinutes: -300,
        },
        location: { latitude: 0, longitude: 2 },
        camera: { make: 'Prueba', model: 'Sintetico' },
        description: { text: 'Descripcion de prueba', source: 'iptc' },
      });
      expect(extracted.privateTags.exif['XMP-dc:Title']).toEqual(
        'Titulo de prueba',
      );
      expect(await readFile(output)).toEqual(before);
    });

    it('extrae pistas, rotación y duración de un MP4 sintético', async () => {
      const rotated = join(directory, 'rotated.mp4');
      ffmpeg(
        '-f',
        'lavfi',
        '-i',
        'color=blue:s=32x16:r=24',
        '-f',
        'lavfi',
        '-i',
        'anullsrc=r=44100:cl=mono',
        '-t',
        '1',
        '-c:v',
        'mpeg4',
        '-c:a',
        'aac',
        '-metadata',
        'location=+06.2442-075.5812/',
        rotated,
      );
      // FFmpeg 8 no longer converts a rotate tag into a display matrix.
      execFileSync(
        'exiftool',
        ['-config', '', '-overwrite_original', '-Rotation=90', rotated],
        { timeout: 10_000 },
      );
      const { metadata, privateTags } = await extractMetadata(rotated);
      expect(metadata).toMatchObject({
        kind: 'video',
        width: 32,
        height: 16,
        location: {
          latitude: 6.2442,
          longitude: -75.5812,
          source: 'quicktime',
        },
        video: {
          durationSeconds: 1,
          codec: 'mpeg4',
          framesPerSecond: 24,
          audio: [{ codec: 'aac', sampleRateHz: 44100, channels: 1 }],
        },
      });
      expect(Math.abs(metadata.video?.rotationDegrees ?? 0)).toBe(90);
      expect(privateTags.probe?.format).not.toHaveProperty('filename');
    });

    it('rechaza un archivo truncado sin invocar los extractores', async () => {
      const truncated = join(directory, 'truncated.png');
      await writeFile(truncated, png.subarray(0, -5));
      await expect(extractMetadata(truncated)).rejects.toMatchObject({
        code: 'INVALID_ORIGINAL',
      });
    });
  },
);
