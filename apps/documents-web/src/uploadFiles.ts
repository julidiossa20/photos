/** A file to upload together with its path relative to the chosen folder, if any. */
export type UploadSource = { file: File; path: string };

const maxDroppedFiles = 5000;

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
  sources: UploadSource[],
) {
  if (sources.length >= maxDroppedFiles) return;
  const path = prefix ? `${prefix}/${entry.name}` : entry.name;
  if (entry.isFile) {
    sources.push({ file: await readFile(entry as FileSystemFileEntry), path });
    return;
  }
  if (entry.isDirectory)
    for (const child of await readDirectory(entry as FileSystemDirectoryEntry))
      await walk(child, path, sources);
}

/**
 * Reads dropped files and, when the browser exposes entries, whole folders with
 * their relative paths. Entries must be taken synchronously inside the drop event.
 */
export function collectDropped(data: DataTransfer): Promise<UploadSource[]> {
  const entries = Array.from(data.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => item.webkitGetAsEntry?.() ?? null);
  if (entries.length === 0 || entries.some((entry) => !entry))
    return Promise.resolve(fromFiles(data.files));
  return (async () => {
    const sources: UploadSource[] = [];
    for (const entry of entries as FileSystemEntry[])
      await walk(entry, '', sources);
    return sources;
  })();
}

/** Import label without slashes so it reads well in the inbox and in history. */
export function importLabel(sources: UploadSource[], date = new Date()) {
  const folder = sources.find((source) => source.path.includes('/'));
  return (
    folder?.path.split('/')[0] ||
    `Importación del ${date.toLocaleDateString('es', { dateStyle: 'long' })}`
  ).slice(0, 255);
}
