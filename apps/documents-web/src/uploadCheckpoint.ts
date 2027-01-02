export type UploadMode = 'inbox' | 'folder';
export type Checkpoint = {
  context: string;
  destination: string;
  preserve: boolean;
  ids: Record<string, string>;
  mode?: UploadMode;
  /** Import batch shared by every file of the same incorporation, including resumed ones. */
  batch?: string;
};
const checkpointKey = 'photos-documents-upload';

export function retrieve(context: string) {
  try {
    const saved = JSON.parse(
      sessionStorage.getItem(checkpointKey) ?? 'null',
    ) as Checkpoint | null;
    return context &&
      saved?.context === context &&
      typeof saved.ids === 'object'
      ? saved
      : undefined;
  } catch {
    return undefined;
  }
}

export function store(checkpoint?: Checkpoint) {
  try {
    if (checkpoint)
      sessionStorage.setItem(checkpointKey, JSON.stringify(checkpoint));
    else sessionStorage.removeItem(checkpointKey);
  } catch {
    /* The same open form can still retry without browser storage. */
  }
}

export async function fileKey(file: File, path: string, ordinal: number) {
  const identifier = new TextEncoder().encode(
    JSON.stringify([
      file.name,
      // Older checkpoints stored `webkitRelativePath`, which is empty for loose files.
      path === file.name ? '' : path,
      file.lastModified,
      file.size,
      ordinal,
    ]),
  );
  const digest = await crypto.subtle.digest('SHA-256', identifier);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}
