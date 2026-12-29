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
