/**
 * Minimal reader of the binary AndroidManifest.xml (AXML) stored in APKs.
 * It only extracts the attributes Photos validates before publishing.
 */

export interface AndroidManifestInfo {
  packageName: string;
  versionCode: number;
  versionName?: string;
  minSdkVersion: number;
  targetSdkVersion?: number;
  debuggable: boolean;
  testOnly: boolean;
}

export class ManifestError extends Error {}

const chunkXml = 0x0003;
const chunkStringPool = 0x0001;
const chunkResourceMap = 0x0180;
const chunkStartElement = 0x0102;

const typeReference = 0x01;
const typeString = 0x03;
const typeIntDec = 0x10;
const typeIntHex = 0x11;
const typeBoolean = 0x12;

/** Framework resource ids of the attributes, used when names are stripped. */
const attributeIds = new Map<number, string>([
  [0x0101021b, 'versionCode'],
  [0x0101021c, 'versionName'],
  [0x0101020c, 'minSdkVersion'],
  [0x01010270, 'targetSdkVersion'],
  [0x0101000f, 'debuggable'],
  [0x01010272, 'testOnly'],
]);

const invalid = () =>
  new ManifestError('El AndroidManifest.xml del APK no es legible.');

function readStringPool(data: Buffer, start: number) {
  const headerSize = data.readUInt16LE(start + 2);
  const size = data.readUInt32LE(start + 4);
  const count = data.readUInt32LE(start + 8);
  const flags = data.readUInt32LE(start + 16);
  const stringsStart = data.readUInt32LE(start + 20);
  const utf8 = (flags & 0x100) !== 0;
  if (count > 100_000 || start + headerSize + count * 4 > start + size)
    throw invalid();
  const strings: string[] = [];
  for (let index = 0; index < count; index++) {
    let position =
      start + stringsStart + data.readUInt32LE(start + headerSize + index * 4);
    if (position >= start + size) throw invalid();
    if (utf8) {
      // Character count, then byte count; each uses one or two bytes.
      position += (data[position] ?? 0) & 0x80 ? 2 : 1;
      let bytes = data[position] ?? 0;
      if (bytes & 0x80) {
        bytes = ((bytes & 0x7f) << 8) | (data[position + 1] ?? 0);
        position += 2;
      } else position += 1;
      if (position + bytes > start + size) throw invalid();
      strings.push(data.toString('utf8', position, position + bytes));
    } else {
      let length = data.readUInt16LE(position);
      position += 2;
      if (length & 0x8000) {
        length = ((length & 0x7fff) << 16) | data.readUInt16LE(position);
        position += 2;
      }
      if (position + length * 2 > start + size) throw invalid();
      strings.push(data.toString('utf16le', position, position + length * 2));
    }
  }
  return strings;
}

type Value = string | number | boolean | undefined;

export function parseAndroidManifest(data: Buffer): AndroidManifestInfo {
  try {
    return parse(data);
  } catch (error) {
    if (error instanceof ManifestError) throw error;
    throw invalid();
  }
}

function parse(data: Buffer): AndroidManifestInfo {
  if (data.length < 8 || data.readUInt16LE(0) !== chunkXml) throw invalid();
  const end = Math.min(data.length, data.readUInt32LE(4));
  let strings: string[] = [];
  let resourceIds: number[] = [];
  const elements: Record<string, Record<string, Value>> = {};
  let position = data.readUInt16LE(2);
  while (position + 8 <= end) {
    const type = data.readUInt16LE(position);
    const headerSize = data.readUInt16LE(position + 2);
    const size = data.readUInt32LE(position + 4);
    if (size < 8 || position + size > end) throw invalid();
    if (type === chunkStringPool) strings = readStringPool(data, position);
    else if (type === chunkResourceMap) {
      resourceIds = [];
      for (
        let item = position + headerSize;
        item + 4 <= position + size;
        item += 4
      )
        resourceIds.push(data.readUInt32LE(item));
    } else if (type === chunkStartElement) {
      const body = position + headerSize;
      const name = strings[data.readUInt32LE(body + 4)] ?? '';
      const attributeStart = data.readUInt16LE(body + 8);
      const attributeSize = data.readUInt16LE(body + 10);
      const count = data.readUInt16LE(body + 12);
      const attributes: Record<string, Value> = {};
      for (let index = 0; index < count; index++) {
        const at = body + attributeStart + index * attributeSize;
        if (at + 20 > position + size) throw invalid();
        const nameIndex = data.readUInt32LE(at + 4);
        const raw = data.readUInt32LE(at + 8);
        const dataType = data[at + 15];
        const value = data.readUInt32LE(at + 16);
        const key =
          attributeIds.get(resourceIds[nameIndex] ?? 0) ?? strings[nameIndex];
        if (!key) continue;
        attributes[key] =
          dataType === typeString
            ? strings[value]
            : dataType === typeIntDec || dataType === typeIntHex
              ? value | 0
              : dataType === typeBoolean
                ? value !== 0
                : dataType === typeReference
                  ? undefined
                  : raw !== 0xffffffff
                    ? strings[raw]
                    : undefined;
      }
      // The first occurrence of each element is the relevant one.
      elements[name] ??= attributes;
    }
    position += size;
  }
  const manifest = elements.manifest;
  if (!manifest) throw invalid();
  const number = (value: Value) =>
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\d+$/.test(value)
        ? Number(value)
        : undefined;
  const flag = (value: Value) => value === true || value === 'true';
  const packageName = manifest.package;
  const versionCode = number(manifest.versionCode);
  if (typeof packageName !== 'string' || !packageName || !versionCode)
    throw new ManifestError(
      'El AndroidManifest.xml no declara el paquete o el código de versión.',
    );
  const sdk = elements['uses-sdk'] ?? {};
  const application = elements.application ?? {};
  const targetSdkVersion = number(sdk.targetSdkVersion);
  return {
    packageName,
    versionCode,
    ...(typeof manifest.versionName === 'string'
      ? { versionName: manifest.versionName }
      : {}),
    minSdkVersion: number(sdk.minSdkVersion) ?? 1,
    ...(targetSdkVersion ? { targetSdkVersion } : {}),
    debuggable: flag(application.debuggable),
    testOnly: flag(application.testOnly) || flag(manifest.testOnly),
  };
}
