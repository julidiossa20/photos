const storeName = 'locks';
const leaseMs = 120_000;

function openLeaseDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('IndexedDB no está disponible.'));
      return;
    }
    const request = indexedDB.open('photos-session-coordination', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

interface Lease {
  owner: string;
  expiresAt: number;
}

function updateLease(
  db: IDBDatabase,
  key: string,
  owner: string,
  release: boolean,
) {
  return new Promise<boolean>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const read = store.get(key);
    let acquired = false;
    read.onsuccess = () => {
      const current: Lease | undefined = read.result;
      if (release) {
        if (current?.owner === owner) store.delete(key);
      } else if (!current || current.expiresAt <= Date.now()) {
        store.put({ owner, expiresAt: Date.now() + leaseMs }, key);
        acquired = true;
      }
    };
    tx.oncomplete = () => resolve(acquired);
    tx.onabort = () => reject(tx.error);
  });
}

export async function withBrowserLease<T>(
  key: string,
  operation: () => Promise<T>,
  waitMs: number,
  requireLock: boolean,
) {
  let db: IDBDatabase;
  try {
    db = await openLeaseDatabase();
  } catch {
    if (requireLock)
      throw new Error(
        'El navegador no puede coordinar la renovación de sesión.',
      );
    return operation();
  }
  const owner = crypto.getRandomValues(new Uint32Array(4)).join('-');
  const deadline = Date.now() + waitMs * 3;
  try {
    while (!(await updateLease(db, key, owner, false))) {
      if (Date.now() >= deadline) {
        throw new Error('Otra pestaña está actualizando la sesión.');
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    try {
      return await operation();
    } finally {
      await updateLease(db, key, owner, true).catch(() => undefined);
    }
  } finally {
    db.close();
  }
}
