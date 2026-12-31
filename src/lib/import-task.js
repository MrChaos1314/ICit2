import { applyInventoryImport, commitInventoryImport } from './import-history';

export async function importTask(data, signal) {
  signal.throwIfAborted();
  const worker = new Worker(new URL('./import-worker.js', import.meta.url), { type: 'module' });
  let abort;
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      worker.onmessage = ({ data }) =>
        data.error ? reject(new Error(data.error)) : resolve(data.result);
      worker.onerror = () =>
        reject(new Error('Could not start spreadsheet processing. Reload ICit2 and try again.'));
      worker.postMessage(data);
    });
  } finally {
    worker.terminate();
    signal.removeEventListener('abort', abort);
  }
}

// Only the renderer owns the live SQLite handle. Never commit a worker's
// snapshot if a background edit or a lock intervened.
export async function importPurchase(db, request, signal) {
  signal.throwIfAborted();
  if (request.rows.length <= 500) return applyInventoryImport(db, request);
  const generation = db.generation;
  const plan = await importTask(
    { task: 'plan', request, existing: db.records('component'), history: db.records('import') },
    signal,
  );
  signal.throwIfAborted();
  return commitInventoryImport(db, plan, generation);
}
