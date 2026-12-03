export type PendingUpload = { id: string; file: File };
type QueuedUpload = PendingUpload & { owner: string };
const maxBytes = 256 * 1024 ** 2;

async function openQueue() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('photos-pending-uploads', 1);
    request.onupgradeneeded = () => {
      request.result
        .createObjectStore('files', { keyPath: ['owner', 'id'] })
        .createIndex('owner', 'owner');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function readPendingUploads(
  owner: string,
): Promise<PendingUpload[]> {
  const db = await openQueue();
  try {
    return await new Promise((resolve, reject) => {
      const request = db
        .transaction('files')
        .objectStore('files')
        .index('owner')
        .getAll(owner);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

async function updateQueue(update: (store: IDBObjectStore) => void) {
  const db = await openQueue();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('files', 'readwrite');
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
      update(transaction.objectStore('files'));
    });
  } finally {
    db.close();
  }
}

export function savePendingUploads(owner: string, items: PendingUpload[]) {
  return updateQueue((store) => {
    const request = store.getAll();
    request.onsuccess = () => {
      const sizes = new Map(
        (request.result as QueuedUpload[]).map((item) => [
          `${item.owner}:${item.id}`,
          item.file.size,
        ]),
      );
      for (const item of items)
        sizes.set(`${owner}:${item.id}`, item.file.size);
      if (
        sizes.size > 200 ||
        [...sizes.values()].reduce((total, size) => total + size, 0) > maxBytes
      ) {
        store.transaction.abort();
        return;
      }
      for (const { id, file } of items) store.put({ id, file, owner });
    };
  });
}

export function clearPendingUploads(owner: string, ids: string[]) {
  return updateQueue((store) => {
    for (const id of ids) store.delete([owner, id]);
  });
}
