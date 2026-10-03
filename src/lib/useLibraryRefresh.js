import { useEffect, useRef, useState } from 'react';
import { refreshLibraryRecords } from './library-refresh';

export function useLibraryRefresh(vault, active, changed) {
  const [progress, setProgress] = useState(null),
    [running, setRunning] = useState(false),
    [error, setError] = useState('');
  const task = useRef(null);
  const cancel = () => {
    task.current?.abort();
    task.current = null;
    setRunning(false);
    setProgress((p) => (p ? { ...p, cancelled: true, name: '' } : p));
  };
  useEffect(() => {
    setProgress(null);
    setError('');
    return cancel;
  }, [vault?.db]);
  const reset = () => {
    if (!task.current) {
      setProgress(null);
      setError('');
    }
  };
  const refresh = async (kind, ids, provider, options) => {
    if (task.current || !active.current) return;
    const target = active.current,
      controller = new AbortController(),
      chosen = new Set(ids);
    task.current = controller;
    setRunning(true);
    setError('');
    setProgress(null);
    try {
      await refreshLibraryRecords({
        kind,
        records: target.db.records('component').filter((c) => chosen.has(c.id)),
        provider,
        options,
        signal: controller.signal,
        getCurrent: (id) =>
          active.current?.db === target.db
            ? target.db.records('component').find((c) => c.id === id)
            : null,
        save: async (record, files) => {
          if (controller.signal.aborted || active.current?.db !== target.db) return;
          target.db.transaction(() => {
            files.forEach((f) => target.db.attach(f));
            target.db.put(record);
          });
          await changed();
        },
        onProgress: (p) => {
          if (task.current === controller) setProgress(p);
        },
      });
    } catch (e) {
      if (task.current === controller) {
        setError(`Refresh stopped: ${e.message}`);
        setProgress((p) => (p ? { ...p, cancelled: true, name: '' } : p));
      }
    } finally {
      if (task.current === controller) {
        task.current = null;
        setRunning(false);
      }
    }
  };
  return { progress, running, error, refresh, cancel, reset };
}
