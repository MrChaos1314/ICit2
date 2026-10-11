import { useEffect, useRef, useState } from 'react';
import {
  readRefreshPreferences,
  REFRESH_PREFS_KEY,
  refreshSupplierRecords,
} from './supplier-refresh';

export function useSupplierRefresh(vault, active, changed) {
  const [preferences, setPreferences] = useState(readRefreshPreferences);
  const [progress, setProgress] = useState(null),
    [running, setRunning] = useState(false),
    [error, setError] = useState('');
  const task = useRef(null),
    latestRefresh = useRef(null);
  const updatePreferences = (patch) =>
    setPreferences((previous) => {
      const next = { ...previous, ...patch };
      localStorage.setItem(REFRESH_PREFS_KEY, JSON.stringify(next));
      return next;
    });
  const cancel = () => {
    task.current?.controller.abort();
    task.current = null;
    setRunning(false);
    setProgress((p) => (p ? { ...p, cancelled: true, name: '' } : p));
  };
  const refresh = async (ids, provider = preferences.provider) => {
    if (task.current || !active.current) return;
    const target = active.current,
      job = { controller: new AbortController() };
    task.current = job;
    setRunning(true);
    setError('');
    try {
      await refreshSupplierRecords({
        records: target.db.records('component').filter((c) => !ids || ids.includes(c.id)),
        provider,
        signal: job.controller.signal,
        getCurrent: (id) =>
          active.current?.db === target.db
            ? target.db.records('component').find((c) => c.id === id)
            : null,
        save: async (record, files = []) => {
          if (job.controller.signal.aborted || active.current?.db !== target.db) return;
          target.db.transaction(() => {
            files.forEach((file) => target.db.attach(file));
            target.db.put(record);
          });
          await changed();
        },
        onProgress: (p) => {
          if (task.current === job) setProgress(p);
        },
      });
    } catch (e) {
      if (task.current === job) {
        setError(`Refresh stopped: ${e.message}`);
        setProgress((p) => (p ? { ...p, cancelled: true, name: '' } : p));
      }
    } finally {
      if (task.current === job) {
        task.current = null;
        setRunning(false);
      }
    }
  };
  latestRefresh.current = refresh;
  useEffect(() => {
    setProgress(null);
    setError('');
    if (vault && preferences.onOpen) latestRefresh.current();
    return cancel;
    // One optional run per unlock, never on preference changes, edits, or autosaves.
  }, [vault?.db]);
  return { preferences, updatePreferences, progress, running, error, refresh, cancel };
}
