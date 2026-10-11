import { useEffect, useRef, useState } from 'react';
import {
  Download,
  Upload,
  GitBranch,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  FileKey2,
} from 'lucide-react';
import { Modal, Field, Notice, Busy } from './common';
import { readFile, download } from '../lib/storage';
import { unseal, createSession } from '../lib/crypto';
import { openDatabase } from '../lib/database';
import { mergePlan, resolveConflict, stockLabel } from '../lib/model';
import { exportWorkbook } from '../lib/importers';
import { preferencesSummary } from '../lib/preferences';

export default function TransferDialog({
  vault,
  onSaveFile,
  onMerge,
  onRekey,
  onLock,
  onClose,
  autoLock,
  setAutoLock,
}) {
  const [tab, setTab] = useState('Share & export'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [source, setSource] = useState(null),
    [username, setUsername] = useState(''),
    [password, setPassword] = useState(''),
    [confirm, setConfirm] = useState('');
  const [plan, setPlan] = useState(null),
    [choices, setChoices] = useState({}),
    [git, setGit] = useState(null),
    [plainOK, setPlainOK] = useState(false);
  const incoming = useRef(null);
  useEffect(() => () => incoming.current?.close(), []);
  const action = async (fn) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const inspectMerge = async () => {
    if (!source) throw new Error('Choose an encrypted inventory file.');
    incoming.current?.close();
    incoming.current = null;
    setPlan(null);
    const opened = await unseal(source.bytes, username, password);
    const db = await openDatabase(opened.bytes);
    if (db.id !== vault.db.id) {
      db.close();
      throw new Error(
        'This file belongs to a different inventory. Merge a copy of this same vault; use spreadsheet import to combine separate inventories.',
      );
    }
    incoming.current = db;
    setPlan(mergePlan(vault.db.records(undefined, true), db.records(undefined, true)));
    setChoices({});
    setPassword('');
  };
  const runGit = async (operation) => {
    if (operation === 'status') {
      setGit(await window.icitDesktop.git('status'));
      return;
    }
    if (operation === 'fetch-copy') {
      const r = await window.icitDesktop.git(operation);
      setSource({ name: r.name, bytes: new Uint8Array(r.data) });
      setTab('Merge a copy');
      setPlan(null);
      setNotice(
        'Fetched the upstream inventory. Unlock it below to review changes. Your local Git branch has not changed.',
      );
      return;
    }
    if (operation === 'commit' || operation === 'push') await onSaveFile(false);
    if (operation === 'pull') {
      await onSaveFile(false);
      const result = await window.icitDesktop.git('pull');
      setNotice(result.message);
      await onLock({ incoming: { bytes: new Uint8Array(result.data), name: result.name } });
      return;
    }
    const result = await window.icitDesktop.git(operation);
    setNotice(result.message);
    setGit(await window.icitDesktop.git('status'));
  };
  const changeSource = async (e) => {
    if (!e.target.files[0]) return;
    const file = e.target.files[0];
    setSource({ name: file.name, bytes: await readFile(file) });
    setPlan(null);
    incoming.current?.close();
    incoming.current = null;
  };
  return (
    <Modal
      title="Your inventory, everywhere"
      subtitle="One encrypted file. No account or hosted database required."
      onClose={onClose}
      wide
    >
      <nav className="tabs">
        {['Share & export', 'Merge a copy', 'Git sync', 'Security'].map((t) => (
          <button
            key={t}
            className={tab === t ? 'active' : ''}
            onClick={() => {
              setTab(t);
              setError('');
              setNotice('');
            }}
          >
            {t}
          </button>
        ))}
      </nav>
      <div className="modal-body">
        {tab === 'Share & export' && (
          <>
            <div className="vault-card">
              <FileKey2 size={33} />
              <div>
                <h3>{vault.name}</h3>
                <p>
                  {vault.db.records('component').length} components · all embedded files and presets
                  included
                </p>
                <small>
                  {vault.path || 'Save an encrypted file to a folder you can share or sync.'}
                </small>
              </div>
            </div>
            <div className="button-row">
              <button
                className="button primary"
                disabled={busy}
                onClick={() =>
                  action(async () => {
                    await onSaveFile(true);
                    setNotice(
                      'Encrypted inventory exported. Copy this file to your other device and unlock it there.',
                    );
                  })
                }
              >
                <Download size={17} />
                Export encrypted .icit file
              </button>
            </div>
            <div className="instruction-steps">
              <div>
                <b>01</b>
                <span>
                  <strong>Save your file</strong>Place the .icit file in a Git checkout, USB drive,
                  or synchronized folder.
                </span>
              </div>
              <div>
                <b>02</b>
                <span>
                  <strong>Open it anywhere</strong>Use ICit2 on the other device, then unlock with
                  the same username and password.
                </span>
              </div>
              <div>
                <b>03</b>
                <span>
                  <strong>Bring changes together</strong>Save before switching devices. If both
                  copies changed, use Merge a copy to review conflicts.
                </span>
              </div>
            </div>
            <div className="section-title top-space">
              <h3>Export for other tools</h3>
              <span className="badge warning">Unencrypted</span>
            </div>
            <p className="muted small">
              CSV and Excel include component fields and stock levels. JSON includes full component
              records, presets, BOM projects, build receipts, and import history. These exports omit
              embedded file contents and do not replace the .icit backup.
            </p>
            <label className="check-label">
              <input
                type="checkbox"
                checked={plainOK}
                onChange={(e) => setPlainOK(e.target.checked)}
              />
              I want to export readable, unencrypted inventory data.
            </label>
            <div className="button-row">
              {['xlsx', 'csv', 'json'].map((format) => (
                <button
                  key={format}
                  className="button secondary"
                  disabled={!plainOK || busy}
                  onClick={() =>
                    action(async () => {
                      const data =
                        format === 'json'
                          ? JSON.stringify(
                              {
                                format: 'icit2-readable-export-v1',
                                exportedAt: new Date().toISOString(),
                                components: vault.db.records('component'),
                                presets: vault.db.records('preset'),
                                projects: vault.db.records('project'),
                                builds: vault.db.records('build'),
                                imports: vault.db.records('import'),
                                preferences: vault.db.records('preferences')[0],
                                attachments: vault.db
                                  .attachments()
                                  .map(({ data, ...a }) => ({ ...a, size: data.length })),
                              },
                              null,
                              2,
                            )
                          : exportWorkbook(vault.db.records('component'), format);
                      download(
                        data,
                        `icit2-inventory.${format}`,
                        format === 'json'
                          ? 'application/json'
                          : format === 'csv'
                            ? 'text/csv'
                            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                      );
                      setNotice(`${format.toUpperCase()} export downloaded.`);
                    })
                  }
                >
                  <Download size={16} />
                  {format.toUpperCase()}
                </button>
              ))}
            </div>
          </>
        )}
        {tab === 'Merge a copy' && (
          <>
            <p className="muted">
              Merge another device’s version of this inventory. Nonconflicting edits and deletions
              are applied automatically. You choose which version to keep when the same record
              changed on both devices.
            </p>
            <label className="dropzone compact">
              <Upload size={23} />
              <strong>{source?.name || 'Choose an incoming .icit file'}</strong>
              <input
                className="sr-only"
                type="file"
                accept=".icit"
                onChange={(e) => action(() => changeSource(e))}
              />
            </label>
            <div className="form-grid top-space">
              <Field label="Incoming vault username">
                <input
                  value={username}
                  autoComplete="off"
                  onChange={(e) => setUsername(e.target.value)}
                />
              </Field>
              <Field label="Incoming vault password">
                <input
                  type="password"
                  autoComplete="off"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </Field>
            </div>
            <button
              className="button secondary"
              disabled={busy || !source}
              onClick={() => action(inspectMerge)}
            >
              <RefreshCw size={16} />
              Unlock & compare
            </button>
            {plan && (
              <>
                <Notice>
                  {plan.updates.length} automatic updates · {plan.conflicts.length} records need
                  your choice. Counts are never added together automatically.
                </Notice>
                {plan.conflicts.map(({ local, incoming: remote }) => (
                  <div className="conflict-card" key={local.id}>
                    <h4>{local.name || remote.name}</h4>
                    <div className="conflict-choices">
                      {[
                        ['local', local],
                        ['incoming', remote],
                      ].map(([key, record]) => (
                        <label key={key} className={choices[local.id] === key ? 'selected' : ''}>
                          <input
                            type="radio"
                            name={local.id}
                            checked={choices[local.id] === key}
                            onChange={() => setChoices((c) => ({ ...c, [local.id]: key }))}
                          />
                          <span>
                            <strong>{key === 'local' ? 'This device' : 'Incoming copy'}</strong>
                            <span>
                              {record.deleted
                                ? 'Deleted'
                                : record.kind === 'component'
                                  ? stockLabel(record)
                                  : record.kind === 'project'
                                    ? 'BOM project'
                                    : record.kind === 'build'
                                      ? 'Build receipt'
                                      : record.kind === 'import'
                                        ? 'Import receipt'
                                        : record.kind === 'preferences'
                                          ? preferencesSummary(record.values)
                                          : 'Preset'}
                            </span>
                            <small>{new Date(record.updatedAt).toLocaleString()}</small>
                          </span>
                        </label>
                      ))}
                    </div>
                    <details>
                      <summary>Compare all fields</summary>
                      <div className="conflict-details">
                        <pre>{JSON.stringify(local, null, 2)}</pre>
                        <pre>{JSON.stringify(remote, null, 2)}</pre>
                      </div>
                    </details>
                  </div>
                ))}
                <button
                  className="button primary"
                  disabled={
                    busy ||
                    plan.conflicts.some((c) => !choices[c.local.id]) ||
                    (!plan.updates.length && !plan.conflicts.length)
                  }
                  onClick={() =>
                    action(async () => {
                      const records = [
                        ...plan.updates,
                        ...plan.conflicts.map((c) =>
                          resolveConflict(c.local, c.incoming, choices[c.local.id]),
                        ),
                      ];
                      await onMerge(records, incoming.current.attachments());
                      setPlan(null);
                      setNotice(
                        'Copies merged and encrypted. Export or save the merged file before switching devices.',
                      );
                      incoming.current.close();
                      incoming.current = null;
                    })
                  }
                >
                  <ShieldCheck size={17} />
                  Apply reviewed merge
                </button>
              </>
            )}
          </>
        )}
        {tab === 'Git sync' && (
          <>
            <div className="section-intro">
              <GitBranch size={27} />
              <h3>A Git repository for your inventory</h3>
              <p>
                Keep your inventory repository separate from the app’s source code. ICit2 uses Git
                and your existing SSH key or credential helper; it never stores GitHub credentials.
              </p>
            </div>
            <div className="code-note">
              git init my-components
              <br />
              cd my-components
              <br /># Save inventory.icit here using ICit2
              <br />
              printf '*.icit binary\n' &gt; .gitattributes
              <br /># Put *.bak and .*.tmp in .gitignore
            </div>
            <p className="muted small">
              For an existing remote, clone it first and save/open your .icit file there. Configure
              an upstream branch using your normal Git client. Keep *.icit as binary; never resolve
              its conflicts with a text merge.
            </p>
            {window.icitDesktop ? (
              <>
                <div className="button-row">
                  <button
                    className="button secondary"
                    disabled={busy || !vault.path}
                    onClick={() => action(() => runGit('status'))}
                  >
                    Check repository
                  </button>
                  <button
                    className="button secondary"
                    disabled={busy || !vault.path}
                    onClick={() => action(() => runGit('commit'))}
                  >
                    Commit inventory
                  </button>
                  <button
                    className="button secondary"
                    disabled={busy || !vault.path}
                    onClick={() => action(() => runGit('push'))}
                  >
                    Push commits
                  </button>
                  <button
                    className="button secondary"
                    disabled={busy || !vault.path}
                    onClick={() => action(() => runGit('pull'))}
                  >
                    Pull & lock
                  </button>
                  <button
                    className="button secondary"
                    disabled={busy || !vault.path}
                    onClick={() => action(() => runGit('fetch-copy'))}
                  >
                    Fetch copy to merge
                  </button>
                </div>
                {!vault.path && (
                  <Notice>
                    Use Export encrypted .icit file to save into a Git checkout first.
                  </Notice>
                )}
                {git && (
                  <div className="code-note">
                    {git.root}
                    <br />
                    {git.branch} → {git.upstream || 'No upstream configured'}
                    <br />
                    {git.status || 'Working tree clean'}
                  </div>
                )}
              </>
            ) : (
              <Notice>
                Use your Git client to pull and push the .icit file. Desktop ICit2 also provides Git
                controls here. Browser ICit2 uses the same file format.
              </Notice>
            )}
            <p className="small muted">
              Pull only accepts a clean, fast-forward update and locks the vault afterward; reopen
              the file from disk to load it. If branches diverge, fetch the remote copy, merge
              records here, and follow the conflict-resolution instructions in docs/SYNC.md. ICit2
              does not force-push or discard a branch.
            </p>
          </>
        )}
        {tab === 'Security' && (
          <>
            <Field label="Lock after inactivity">
              <select value={autoLock} onChange={(e) => setAutoLock(Number(e.target.value))}>
                <option value="5">5 minutes</option>
                <option value="15">15 minutes</option>
                <option value="30">30 minutes</option>
                <option value="0">Only when I lock or close the app</option>
              </select>
            </Field>
            <p className="small muted">
              Saved records are encrypted before locking. Unsaved editor forms are discarded on
              automatic lock. Credentials stay in memory only; recovery storage contains ciphertext.
            </p>
            <div className="section-title top-space">
              <h3>Change the vault credentials</h3>
            </div>
            <p className="muted small">
              This re-encrypts the current inventory. Existing exports, backups, and Git history
              retain their old encryption credentials.
            </p>
            <div className="form-grid">
              <Field label="New vault username">
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="off"
                />
              </Field>
              <Field label="New password (12+ characters)">
                <input
                  value={password}
                  type="password"
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                />
              </Field>
              <Field label="Confirm new password">
                <input
                  value={confirm}
                  type="password"
                  onChange={(e) => setConfirm(e.target.value)}
                  autoComplete="new-password"
                />
              </Field>
            </div>
            <button
              className="button primary"
              disabled={busy || !username || password.length < 12}
              onClick={() =>
                action(async () => {
                  if (password !== confirm) throw new Error('The passwords do not match.');
                  await onRekey(await createSession(username, password));
                  setPassword('');
                  setConfirm('');
                  setNotice(
                    'Credentials changed. Export the updated vault and use the new credentials on your other devices.',
                  );
                })
              }
            >
              <LockKeyhole size={16} />
              Update encryption
            </button>
          </>
        )}
        <Notice>{notice}</Notice>
        <Notice error>{error}</Notice>
        {busy && <Busy />}
      </div>
      <footer className="modal-footer">
        <span className="spacer" />
        <button className="button secondary" onClick={onClose} disabled={busy}>
          Done
        </button>
      </footer>
    </Modal>
  );
}
