import { useEffect, useState } from 'react';
import {
  FolderOpen,
  LockKeyhole,
  LockKeyholeOpen,
  ShieldCheck,
  FileKey2,
  HardDrive,
  ArrowRight,
} from 'lucide-react';
import { Brand, Field, Notice, Busy } from './common';
import { cacheGet, cacheSet, readFile, acquireSessionLock, download } from '../lib/storage';
import { createSession } from '../lib/crypto';
import {
  encodeInventory,
  isPlainInventory,
  openInventory,
  PLAIN_SESSION,
} from '../lib/inventory-file';
import { openDatabase } from '../lib/database';
import { exampleComponents } from '../lib/examples';
import ThemeToggle from './ThemeToggle';
import { initializePreferences, readDevicePreferences } from '../lib/preferences';

export default function Gate({ onOpen, theme, onToggleTheme }) {
  const [mode, setMode] = useState('create'),
    [cache, setCache] = useState(null),
    [file, setFile] = useState(null);
  const [username, setUsername] = useState(''),
    [password, setPassword] = useState(''),
    [confirm, setConfirm] = useState('');
  const [examples, setExamples] = useState(false),
    [createPlain, setCreatePlain] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true),
    [startupPath, setStartupPath] = useState(null);
  const plain = mode === 'create' ? createPlain : isPlainInventory((file || cache)?.bytes);
  const ProtectionIcon = plain ? LockKeyholeOpen : LockKeyhole;
  useEffect(() => {
    let active = true;
    Promise.allSettled([cacheGet(), window.icitDesktop?.startupVault()])
      .then(([recovery, startup]) => {
        if (!active) return;
        if (recovery.status === 'fulfilled' && recovery.value) {
          setCache(recovery.value);
          setMode('open');
        }
        if (startup.status === 'fulfilled' && startup.value) {
          const value = startup.value;
          setStartupPath(value.path);
          setMode('open');
          if (value.error) setError(value.error);
          else setFile({ ...value, bytes: new Uint8Array(value.data) });
        } else if (startup.status === 'rejected') setError(startup.reason.message);
        else if (recovery.status === 'rejected') setError(recovery.reason.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);
  const rememberFile = async (enabled) => {
    const previous = startupPath;
    setStartupPath(enabled ? file.path : null);
    setBusy(true);
    setError('');
    try {
      const result = await window.icitDesktop.setStartupVault(enabled);
      setStartupPath(result.path);
    } catch (error) {
      setStartupPath(previous);
      setError(error.message);
    } finally {
      setBusy(false);
    }
  };
  const choose = async (event) => {
    if (busy || loading) return;
    setBusy(true);
    try {
      setError('');
      if (window.icitDesktop && !event) {
        const result = await window.icitDesktop.openVault();
        if (result) {
          setFile({ ...result, bytes: new Uint8Array(result.data) });
          setMode('open');
        }
      } else if (event?.target.files[0]) {
        const f = event.target.files[0];
        await window.icitDesktop?.detach();
        setFile({ bytes: await readFile(f), name: f.name });
        setMode('open');
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const submit = async (e) => {
    e.preventDefault();
    if (loading || busy) return;
    setBusy(true);
    setError('');
    let db, release;
    try {
      let session,
        bytes,
        name = 'inventory.icit',
        path = '',
        recoveryBackup = '';
      if (mode === 'create') {
        if (!plain && password !== confirm) throw new Error('The passwords do not match.');
        if (
          cache &&
          !window.confirm(
            'A recovery copy is stored on this device. Creating a new vault replaces that recovery copy. Continue only if you have exported the existing vault.',
          )
        ) {
          setBusy(false);
          return;
        }
        await window.icitDesktop?.detach();
        session = plain ? PLAIN_SESSION : await createSession(username, password);
        db = await openDatabase();
        if (examples) exampleComponents().forEach((c) => db.put(c));
      } else {
        const source = file || cache;
        if (!source) throw new Error('Choose an .icit inventory file first.');
        if (!file?.path) await window.icitDesktop?.detach();
        ({ db, session } = await openInventory(source.bytes, username, password));
        bytes = new Uint8Array(source.bytes);
        name = source.name;
        path = file?.path || '';
      }
      release = await acquireSessionLock();
      if (mode === 'open' && file?.path && cache && window.icitDesktop?.preserveRecovery) {
        const recovered = new Uint8Array(cache.bytes);
        if (recovered.length !== file.bytes.length || recovered.some((b, i) => b !== file.bytes[i]))
          recoveryBackup = (await window.icitDesktop.preserveRecovery(recovered)).path;
      }
      const preferencesAdded = initializePreferences(db, { ...readDevicePreferences(), theme });
      if (!bytes || preferencesAdded) bytes = await encodeInventory(db, session);
      await cacheSet({ bytes, name, savedAt: new Date().toISOString() });
      setPassword('');
      setConfirm('');
      onOpen({ db, session, name, path, bytes, release, preferencesAdded, recoveryBackup });
      db = null;
      release = null;
    } catch (err) {
      db?.close();
      release?.();
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="gate">
      <section className="gate-intro">
        <Brand large />
        <div className="gate-message">
          <div className="eyebrow">A PLACE FOR EVERY PART</div>
          <h1>
            Your workbench,
            <br />
            in order.
          </h1>
          <p>
            From that one mystery IC to a drawer full of 0603s. Find what you have. Know what you
            can build.
          </p>
          <div className="gate-points">
            <span>
              <FileKey2 />
              One file with optional encryption
            </span>
            <span>
              <HardDrive />
              Works offline, travels with you
            </span>
            <span>
              <ShieldCheck />
              Your data. Your keys.
            </span>
          </div>
        </div>
        <div className="gate-foot">
          ICit2 <span>Component library · v0.18</span>
        </div>
      </section>
      <section className="gate-form-wrap">
        <div className="gate-appearance">
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
        </div>
        <form className="gate-form" onSubmit={submit}>
          <div className="lock-emblem">
            <ProtectionIcon size={27} />
          </div>
          <h2>
            {mode === 'create' ? 'Make room for your components.' : 'Open your component library.'}
          </h2>
          <p className="muted">
            {plain
              ? 'Anyone with the file or its local recovery copy can read all records and attachments.'
              : 'Your username and password encrypt the inventory itself. There’s no online account.'}
          </p>
          <div className="segmented">
            <button
              type="button"
              disabled={loading || busy}
              className={mode === 'create' ? 'active' : ''}
              onClick={() => {
                setMode('create');
                setError('');
              }}
            >
              Create inventory
            </button>
            <button
              type="button"
              disabled={loading || busy}
              className={mode === 'open' ? 'active' : ''}
              onClick={() => {
                setMode('open');
                setError('');
              }}
            >
              Open inventory
            </button>
          </div>
          {mode === 'open' && (
            <div className="file-choice">
              {window.icitDesktop ? (
                <button
                  type="button"
                  className="button secondary full"
                  disabled={loading || busy}
                  onClick={() => choose()}
                >
                  <FolderOpen size={17} />
                  Choose .icit file
                </button>
              ) : (
                <label className="button secondary full">
                  <FolderOpen size={17} />
                  Choose .icit file
                  <input
                    className="sr-only"
                    type="file"
                    accept=".icit"
                    disabled={busy || loading}
                    onChange={choose}
                  />
                </label>
              )}
              {file ? (
                <p className="file-selection">
                  Selected: <strong>{file.name}</strong>
                  {file.path && <small>{file.path}</small>}
                </p>
              ) : (
                cache && (
                  <p className="file-selection">
                    Using local recovery: <strong>{cache.name}</strong>
                    <small>
                      Saved {new Date(cache.savedAt).toLocaleString()}. Open the shared file to pick
                      up changes from another device.
                    </small>
                  </p>
                )
              )}
              {file && cache && (
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() => setFile(null)}
                >
                  Use local recovery instead
                </button>
              )}
              {file?.path && (
                <>
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={startupPath === file.path}
                      disabled={busy}
                      onChange={(e) => rememberFile(e.target.checked)}
                    />
                    Open this file automatically on this device
                  </label>
                  <p className="small muted">
                    After opening, saved changes update this file automatically.{' '}
                    {!plain && 'Your password is still required. '}This choice stays on this device.
                  </p>
                </>
              )}
              {startupPath && startupPath !== file?.path && (
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() => rememberFile(false)}
                >
                  Forget startup file
                </button>
              )}
            </div>
          )}
          {mode === 'create' && (
            <label className="check-label">
              <input
                type="checkbox"
                checked={!createPlain}
                disabled={loading || busy}
                onChange={(e) => {
                  setCreatePlain(!e.target.checked);
                  setUsername('');
                  setPassword('');
                  setConfirm('');
                  setError('');
                }}
              />
              Protect this inventory with a password
            </label>
          )}
          {plain ? (
            <Notice>Unencrypted inventory · No password required</Notice>
          ) : (
            <>
              <Field label="Vault username">
                <input
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  placeholder="e.g. mrchaos"
                />
              </Field>
              <Field label={mode === 'create' ? 'Choose a password' : 'Vault password'}>
                <input
                  type="password"
                  autoComplete={mode === 'create' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={mode === 'create' ? 12 : undefined}
                  required
                  placeholder={
                    mode === 'create' ? 'At least 12 characters' : 'Your encryption password'
                  }
                />
              </Field>
              {mode === 'create' && (
                <Field label="Confirm password">
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    required
                  />
                </Field>
              )}
            </>
          )}
          {mode === 'create' && (
            <>
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={examples}
                  onChange={(e) => setExamples(e.target.checked)}
                />
                Include four clearly labeled example components
              </label>
              {!plain && (
                <p className="small muted">
                  Keep both credentials safe. There is no password reset or recovery key.
                </p>
              )}
            </>
          )}
          {cache && (
            <button
              type="button"
              className="text-button"
              onClick={() => download(cache.bytes, cache.name || 'recovery.icit')}
            >
              Download {isPlainInventory(cache.bytes) ? 'unencrypted' : 'encrypted'} recovery copy
            </button>
          )}
          <Notice error>{error}</Notice>
          <button className="button primary full" disabled={busy || loading}>
            {loading ? (
              <Busy>Loading your saved inventory…</Busy>
            ) : busy ? (
              <Busy>Opening your workbench…</Busy>
            ) : (
              <>
                {mode === 'create'
                  ? plain
                    ? 'Create unencrypted inventory'
                    : 'Create encrypted inventory'
                  : plain
                    ? 'Open without password'
                    : 'Unlock inventory'}
                <ArrowRight size={17} />
              </>
            )}
          </button>
          <p className="gate-security">
            <ProtectionIcon size={13} />
            {plain ? 'Stored without encryption' : 'AES-256-GCM · encrypted locally'}
          </p>
        </form>
      </section>
    </main>
  );
}
