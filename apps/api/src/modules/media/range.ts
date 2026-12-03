export function readByteRange(header: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!match || size < 1 || (!match[1] && !match[2])) return null;
  const last = size - 1;
  if (!match[1]) {
    const suffix = Number(match[2]);
    return Number.isSafeInteger(suffix) && suffix > 0
      ? { start: Math.max(0, size - suffix), end: last }
      : null;
  }
  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : last;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start > end ||
    start > last
  )
    return null;
  return { start, end: Math.min(end, last) };
}
