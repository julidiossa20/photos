/** A file to upload together with its path relative to the chosen folder, if any. */
export type UploadSource = { file: File; path: string };

/** Files accepted in one upload; the rest wait in a queue for the next batch. */
export const uploadBatchLimit = 5000;

/** Result of reading a drop: readable files and paths the browser refused to read. */
export type DroppedSources = { sources: UploadSource[]; unreadable: string[] };

export function fromFiles(files: Iterable<File>): UploadSource[] {
  return Array.from(files, (file) => ({
    file,
    path: file.webkitRelativePath || file.name,
  }));
}

function readFile(entry: FileSystemFileEntry) {
  return new Promise<File>((resolve, reject) => entry.file(resolve, reject));
}

async function readDirectory(entry: FileSystemDirectoryEntry) {
  const reader = entry.createReader();
  const entries: FileSystemEntry[] = [];
  // Browsers return directory contents in chunks until an empty read.
  for (;;) {
    const chunk = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    );
    if (chunk.length === 0) return entries;
    entries.push(...chunk);
  }
}

async function walk(
  entry: FileSystemEntry,
  prefix: string,
  result: DroppedSources,
) {
  const path = prefix ? `${prefix}/${entry.name}` : entry.name;
  try {
    if (entry.isFile) {
      result.sources.push({
        file: await readFile(entry as FileSystemFileEntry),
        path,
      });
      return;
    }
    if (entry.isDirectory)
      for (const child of await readDirectory(
        entry as FileSystemDirectoryEntry,
      ))
        await walk(child, path, result);
  } catch {
    result.unreadable.push(entry.isDirectory ? `${path}/` : path);
  }
}

/**
 * Reads dropped files and, when the browser exposes entries, whole folders with
 * their relative paths. Nothing is dropped silently: unreadable paths are
 * reported and the caller splits large drops into batches.
 * Entries must be taken synchronously inside the drop event.
 */
export function collectDropped(data: DataTransfer): Promise<DroppedSources> {
  const entries = Array.from(data.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => item.webkitGetAsEntry?.() ?? null);
  if (entries.length === 0 || entries.some((entry) => !entry))
    return Promise.resolve({ sources: fromFiles(data.files), unreadable: [] });
  return (async () => {
    const result: DroppedSources = { sources: [], unreadable: [] };
    for (const entry of entries as FileSystemEntry[])
      await walk(entry, '', result);
    return result;
  })();
}

/** Splits new sources into the ones that fit in the current batch and the queue. */
export function splitBatch(
  sources: UploadSource[],
  used: number,
  limit = uploadBatchLimit,
) {
  const room = Math.max(limit - used, 0);
  return { accepted: sources.slice(0, room), queued: sources.slice(room) };
}
/** Import label without slashes so it reads well in the inbox and in history. */
export function importLabel(sources: UploadSource[], date = new Date()) {
  const folder = sources.find((source) => source.path.includes('/'));
  return (
    folder?.path.split('/')[0] ||
    `Importación del ${date.toLocaleDateString('es', { dateStyle: 'long' })}`
  ).slice(0, 255);
}
