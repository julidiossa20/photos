const databaseName = 'photos-pending-uploads';
const noticeKey = 'photos-legacy-uploads-notice';

function count(): Promise<number> {
  return new Promise((resolve) => {
    const request = indexedDB.open(databaseName);
    request.onupgradeneeded = () => {
      // The old queue never existed on this device.
      request.transaction?.abort();
      resolve(0);
    };
    request.onerror = () => resolve(0);
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('files')) {
        db.close();
        resolve(0);
        return;
      }
      const counter = db.transaction('files').objectStore('files').count();
      counter.onsuccess = () => {
        db.close();
        resolve(counter.result);
      };
      counter.onerror = () => {
        db.close();
        resolve(0);
      };
    };
  });
}

/**
 * Removes the copies kept by the old in-app Android queue, replaced by the
 * native transfer queue. Returns how many files must be selected again, only
 * the first time so the notice is shown once.
 */
export async function discardLegacyPendingUploads(): Promise<number> {
  if (typeof indexedDB === 'undefined') return 0;
  const pending = await count();
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(databaseName);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
  if (!pending || localStorage.getItem(noticeKey)) return 0;
  localStorage.setItem(noticeKey, '1');
  return pending;
}
