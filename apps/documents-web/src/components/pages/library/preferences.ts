import type { DocumentDateCriterion } from '@photos/shared';

export type Level = 'years' | 'months' | 'documents';
export type Layout = 'grid' | 'list';
export type Density = 'comfortable' | 'normal' | 'compact';
export type LibraryPreferences = {
  level: Level;
  layout: Layout;
  density: Density;
  criterion: DocumentDateCriterion;
  sidebar: 'open' | 'closed';
};

const preferencesKey = 'photos-documents-library';
const foldersKey = 'photos-documents-folders';
const defaults: LibraryPreferences = {
  level: 'documents',
  layout: 'grid',
  density: 'normal',
  criterion: 'document',
  sidebar: 'open',
};
const allowed: { [Key in keyof LibraryPreferences]: readonly string[] } = {
  level: ['years', 'months', 'documents'],
  layout: ['grid', 'list'],
  density: ['comfortable', 'normal', 'compact'],
  criterion: ['document', 'added', 'expiry'],
  sidebar: ['open', 'closed'],
};

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private browsing or a full quota keep the defaults for this session.
  }
}

/** Stored preferences are validated because older or edited values may remain in the browser. */
export function readPreferences(): LibraryPreferences {
  const stored = read(preferencesKey);
  const result = { ...defaults };
  if (stored && typeof stored === 'object')
    for (const key of Object.keys(defaults) as (keyof LibraryPreferences)[]) {
      const value = (stored as Record<string, unknown>)[key];
      if (typeof value === 'string' && allowed[key].includes(value))
        Object.assign(result, { [key]: value });
    }
  return result;
}
export function savePreferences(value: LibraryPreferences) {
  write(preferencesKey, value);
}

type FolderShortcuts = { favorites: string[]; recent: string[] };
export function readFolderShortcuts(): FolderShortcuts {
  const stored = read(foldersKey) as Partial<FolderShortcuts> | null;
  const list = (value: unknown) =>
    Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string')
      : [];
  return {
    favorites: list(stored?.favorites).slice(0, 30),
    recent: list(stored?.recent).slice(0, 5),
  };
}
export function toggleFavoriteFolder(id: string) {
  const current = readFolderShortcuts();
  const favorites = current.favorites.includes(id)
    ? current.favorites.filter((item) => item !== id)
    : [...current.favorites, id].slice(-30);
  write(foldersKey, { ...current, favorites });
  return favorites;
}
export function rememberFolder(id: string) {
  const current = readFolderShortcuts();
  write(foldersKey, {
    ...current,
    recent: [id, ...current.recent.filter((item) => item !== id)].slice(0, 5),
  });
}
