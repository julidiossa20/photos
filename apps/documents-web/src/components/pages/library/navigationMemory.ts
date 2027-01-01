/**
 * Remembers where the library was left so returning from the viewer restores
 * the same folder, filters, period, scroll position and neighbour documents.
 */
const key = 'photos-documents-navigation';
const maxIds = 600;

export type LibraryPosition = {
  from: string;
  id?: string;
  period?: string;
  scrollY: number;
  ids: string[];
};

export function readPosition(): LibraryPosition | undefined {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (
      value &&
      typeof value.from === 'string' &&
      typeof value.scrollY === 'number' &&
      Array.isArray(value.ids)
    )
      return value as LibraryPosition;
  } catch {
    // A corrupt entry simply starts the library from the top.
  }
  return undefined;
}

export function savePosition(position: LibraryPosition) {
  try {
    const ids = position.ids;
    // Keep a window around the opened document so long sessions stay small.
    const index = position.id ? ids.indexOf(position.id) : -1;
    const start = Math.max(
      0,
      Math.min(index - maxIds / 2, ids.length - maxIds),
    );
    sessionStorage.setItem(
      key,
      JSON.stringify({ ...position, ids: ids.slice(start, start + maxIds) }),
    );
  } catch {
    // Storage may be unavailable; navigation keeps working without restore.
  }
}

/** Previous and next documents within the set the viewer was opened from. */
export function neighbours(from: string, id: string) {
  const position = readPosition();
  if (position?.from !== from) return {};
  const index = position.ids.indexOf(id);
  if (index < 0) return {};
  return {
    previous: position.ids[index - 1],
    next: position.ids[index + 1],
  };
}
