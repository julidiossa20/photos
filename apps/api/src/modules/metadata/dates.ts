import type { MediaMetadata } from '@photos/shared';

type Capture = NonNullable<MediaMetadata['capturedAt']>;

export function unixSeconds(value: unknown): string | null {
  if (typeof value !== 'string' || !/^-?\d{1,15}$/.test(value)) return null;
  const date = new Date(Number(value) * 1000);
  if (
    !Number.isFinite(date.getTime()) ||
    date.getUTCFullYear() < 1 ||
    date.getUTCFullYear() > 9999
  )
    return null;
  return date.toISOString();
}

export function embeddedCapture(
  value: unknown,
  source: Capture['source'],
  separateOffset?: unknown,
  subsecond?: unknown,
): Capture | null {
  if (typeof value !== 'string') return null;
  const match =
    /^(\d{4})[:-](\d\d)[:-](\d\d)[T ](\d\d:\d\d:\d\d)(\.\d+)?(Z|[+-]\d\d:\d\d)?$/.exec(
      value,
    );
  if (!match) return null;
  const fraction =
    match[5] ??
    (typeof subsecond === 'string' && /^\d+$/.test(subsecond)
      ? `.${subsecond}`
      : '');
  const localTime = `${match[1]}-${match[2]}-${match[3]}T${match[4]}${fraction.slice(0, 4)}`;
  const wallTime = new Date(`${localTime}Z`);
  if (
    !Number.isFinite(wallTime.getTime()) ||
    !wallTime.toISOString().startsWith(localTime)
  )
    return null;
  const text = match[6] ?? separateOffset;
  if (text === 'Z')
    return {
      instant: wallTime.toISOString(),
      localTime,
      offsetMinutes: 0,
      source,
    };
  const offset =
    typeof text === 'string' ? /^([+-])(\d\d):(\d\d)$/.exec(text) : null;
  if (!offset) return { instant: null, localTime, offsetMinutes: null, source };
  const minutes = Number(offset[2]) * 60 + Number(offset[3]);
  if (minutes > 840 || Number(offset[3]) > 59 || text === '-00:00')
    return { instant: null, localTime, offsetMinutes: null, source };
  const offsetMinutes = offset[1] === '-' ? -minutes : minutes;
  const date = new Date(wallTime.getTime() - offsetMinutes * 60_000);
  const instant =
    date.getUTCFullYear() >= 1 && date.getUTCFullYear() <= 9999
      ? date.toISOString()
      : null;
  return { instant, localTime, offsetMinutes, source };
}
