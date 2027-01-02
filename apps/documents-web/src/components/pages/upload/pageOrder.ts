/** New order after moving one captured page up or down; unchanged at the edges. */
export function movePage<T>(pages: readonly T[], index: number, step: -1 | 1) {
  const target = index + step;
  const next = [...pages];
  const moved = next[index];
  const other = next[target];
  if (moved === undefined || other === undefined) return next;
  next[index] = other;
  next[target] = moved;
  return next;
}

export function removePage<T>(pages: readonly T[], index: number) {
  return pages.filter((_, position) => position !== index);
}

/** Name for the PDF built from captured pages, safe as a file name. */
export function scanFileName(name: string, now = new Date()) {
  const clean = name
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.pdf$/i, '');
  const pad = (value: number) => String(value).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}.${pad(now.getMinutes())}`;
  return `${clean || `Documento escaneado ${stamp}`}.pdf`;
}
