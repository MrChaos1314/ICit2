let database;
// Hold an origin-scoped Web Lock for the unlocked session so two tabs cannot
// silently replace each other's recovery copy.
export function acquireSessionLock() {
  if (!navigator.locks) return Promise.resolve(() => {});
  return new Promise((resolve, reject) => {
    navigator.locks
      .request('icit2-unlocked-session', { ifAvailable: true }, (lock) => {
        if (!lock) {
          reject(
            new Error('ICit2 is already unlocked in another tab or window. Lock it there first.'),
          );
          return;
        }
        return new Promise((release) => resolve(release));
      })
      .catch(reject);
  });
}
async function cacheDb() {
  if (database) return database;
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('icit2-encrypted-cache', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('vaults');
    request.onsuccess = () => {
      database = request.result;
      resolve(database);
    };
    request.onerror = () =>
      reject(
        new Error('Local recovery storage is unavailable. Check browser storage permissions.'),
      );
  });
}
export async function cacheGet(key = 'current') {
  const db = await cacheDb();
  return new Promise((resolve, reject) => {
    const r = db.transaction('vaults').objectStore('vaults').get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
// Keep the most recent inventory in the original slot, so an existing profile
// needs no migration until the user actually switches inventories. Store the
// other snapshots once, with a small index for the locked selection screen.
export async function recoveryList() {
  return (await cacheGet('others')) || [];
}
export async function cacheSet(value, switching) {
  const db = await cacheDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('vaults', 'readwrite');
    const store = tx.objectStore('vaults');
    try {
      if (switching) {
        const { previous, others, selected } = switching;
        const remaining = others.filter(({ key }) => key !== selected);
        if (selected) store.delete(selected);
        if (previous && previous.inventoryId !== value.inventoryId) {
          const key = crypto.randomUUID();
          store.put(previous, key);
          const { name, savedAt, inventoryId } = previous;
          remaining.unshift({ key, name, savedAt, inventoryId });
        }
        store.put(remaining, 'others');
      }
      store.put(value, 'current');
    } catch (error) {
      tx.abort();
      reject(error);
      return;
    }
    tx.oncomplete = resolve;
    tx.onabort = tx.onerror = () =>
      reject(
        new Error(
          'Could not save recovery copy. Export your vault now; browser storage may be full.',
        ),
      );
  });
}
export async function cacheClear() {
  const db = await cacheDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('vaults', 'readwrite');
    tx.objectStore('vaults').delete('current');
    tx.oncomplete = resolve;
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
export function download(data, filename, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export async function readFile(file, max = 200 * 1024 * 1024) {
  if (file.size > max)
    throw new Error(`File is too large (maximum ${Math.round(max / 1024 / 1024)} MB).`);
  return new Uint8Array(await file.arrayBuffer());
}
