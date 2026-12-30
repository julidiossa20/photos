// Blob retains file slices, so the browser only reads the chunk being sent.
export async function folderTransfer(body: FormData) {
  const members: { path: string; file: File }[] = [];
  for (const [key, file] of body) {
    if (typeof file === 'string' || !key.startsWith('file:'))
      throw Error('Ruta de archivo incorrecta.');
    members.push({ path: decodeURIComponent(key.slice(5)), file });
  }
  members.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const bytes = new TextEncoder().encode(
    JSON.stringify(
      members.map(({ path, file }) => ({ path, size: file.size })),
    ),
  );
  if (bytes.length > 8 * 1024 ** 2)
    throw Error('Divide la carpeta en grupos con menos rutas.');
  const length = new ArrayBuffer(4);
  new DataView(length).setUint32(0, bytes.length, true);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  const label = Array.from(new Uint8Array(hash), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
  return new File(
    [length, bytes, ...members.map((m) => m.file)],
    `Carpeta-${label}.zip`,
  );
}

import { api } from '../../../services/api';

const target = 256 * 1024 ** 2;
export function folderBatches(body: FormData) {
  const batches: FormData[] = [];
  let part = new FormData();
  let bytes = 0;
  for (const [key, file] of body) {
    if (typeof file === 'string') throw new Error('Se esperaba un archivo.');
    if (bytes && bytes + file.size > target) {
      batches.push(part);
      part = new FormData();
      bytes = 0;
    }
    part.append(key, file);
    bytes += file.size;
  }
  batches.push(part);
  return batches;
}
export async function sendFolder(
  body: FormData,
  progress: (value: number) => void,
) {
  const batches = folderBatches(body);
  if (batches.length === 1) return api.uploadTakeoutFolder(body);
  let id: string | undefined;
  for (const [index, batch] of batches.entries()) {
    const more = index < batches.length - 1;
    const result = await api.uploadTakeoutFolder(batch, undefined, {
      id,
      more,
    });
    if (!more) return result;
    id = result.id;
    progress(Math.round((100 * (index + 1)) / batches.length));
  }
  throw new Error('Falta el resultado de la carpeta.');
}
