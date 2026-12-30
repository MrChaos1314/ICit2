import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Field, Notice, Busy } from './common';
import { componentValue } from '../lib/component-value';
import { readFile } from '../lib/storage';
import { isPlainInventory, openInventory } from '../lib/inventory-file';
import { PREFIX_LENGTH } from '../../electron/inventory-format.mjs';
import { stockLabel } from '../lib/model';
import { compareInventories, compareProject } from '../lib/inventory-comparison';

const labels = {
  match: 'Matching identifiers',
  review: 'Review needed',
  missing: 'No matching part number',
  unidentified: 'Identifiers needed',
  other: 'Only in other file',
  available: 'Available',
  short: 'Insufficient stock',
  count: 'Count needed',
};
function Part({ component }) {
  if (!component) return <span>—</span>;
  const value = componentValue(component);
  return (
    <div className="comparison-part">
      <strong>{component.name}</strong>
      <span>
        {[component.mpn, component.manufacturer, component.package].filter(Boolean).join(' · ') ||
          'No part identifiers'}
      </span>
      {component.supplierPart && (
        <span>
          {component.supplier} {component.supplierPart}
        </span>
      )}
      {value && (
        <span>
          {value.label}: {value.value}
        </span>
      )}
      <b>{stockLabel(component)}</b>
    </div>
  );
}
function Availability({ result }) {
  return (
    <div className="comparison-part">
      <strong>{labels[result.status]}</strong>
      {result.component && (
        <span>
          {result.component.name} · {stockLabel(result.component)}
        </span>
      )}
      {result.reasons.map((r, i) => (
        <small key={i}>{r}</small>
      ))}
      {result.candidates?.length > 1 && (
        <small>Candidates: {result.candidates.map((c) => c.name).join(', ')}</small>
      )}
    </div>
  );
}
export default function CompareDialog({ vault, components, onClose }) {
  const [file, setFile] = useState(null),
    [username, setUsername] = useState(''),
    [password, setPassword] = useState('');
  const [incoming, setIncoming] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('Parts'),
    [query, setQuery] = useState(''),
    [filter, setFilter] = useState('all'),
    [limit, setLimit] = useState(100);
  const [projectId, setProjectId] = useState(''),
    [boards, setBoards] = useState('1');
  const generation = useRef(0);
  const [plain, setPlain] = useState(false);
  const choose = async (e) => {
    const token = ++generation.current;
    const selected = e.target.files[0];
    setIncoming(null);
    setFile(null);
    setPlain(false);
    setPassword('');
    setUsername('');
    setError('');
    setLimit(100);
    if (!selected) return;
    try {
      const prefix = await readFile(selected.slice(0, PREFIX_LENGTH));
      if (token !== generation.current) return;
      setPlain(isPlainInventory(prefix));
      setFile(selected);
    } catch (e) {
      if (token === generation.current) setError(e.message);
    }
  };
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  const projects = vault.db.records('project');
  const project = projects.find((p) => p.id === projectId);
  const rows = useMemo(
    () => (incoming ? compareInventories(components, incoming.components) : []),
    [components, incoming],
  );
  const plan = useMemo(
    () =>
      incoming && project ? compareProject(project, components, incoming.components, boards) : null,
    [project, components, incoming, boards],
  );
  const shown = rows.filter(
    (r) =>
      (filter === 'all' || r.status === filter) &&
      [r.current, ...r.candidates]
        .filter(Boolean)
        .some((c) =>
          [c.name, c.mpn, c.supplier, c.supplierPart, c.manufacturer, c.package]
            .join(' ')
            .toLowerCase()
            .includes(query.toLowerCase()),
        ),
  );
  const unlock = async (e) => {
    e.preventDefault();
    if (busy || !file || (!plain && (!username.trim() || !password))) return;
    const token = ++generation.current;
    setBusy(true);
    setError('');
    setIncoming(null);
    let db;
    try {
      const bytes = await readFile(file);
      if (token !== generation.current) return;
      ({ db } = await openInventory(bytes, username, password));
      if (token === generation.current) {
        setIncoming({ name: file.name, id: db.id, components: db.records('component') });
        setUsername('');
      }
    } catch (e) {
      if (token === generation.current) setError(e.message);
    } finally {
      db?.close();
      if (token === generation.current) {
        setPassword('');
        setBusy(false);
      }
    }
  };
  return (
    <Modal
      title="Compare inventories"
      subtitle="Compare a shared inventory and check parts for your projects."
      onClose={onClose}
      wide
      className="comparison-modal"
    >
      <div className="modal-body">
        <p className="muted">
          The comparison is read-only. Each file keeps its own stock; opening the other file does
          not change your save location.
        </p>
        <form onSubmit={unlock} className="comparison-source">
          <Field label="Other inventory (.icit)">
            <input type="file" accept=".icit" disabled={busy} onChange={choose} />
          </Field>
          {!incoming && (
            <>
              {plain ? (
                <Notice>This file is unencrypted. No password is required.</Notice>
              ) : (
                <div className="comparison-controls">
                  <Field label="Other file username">
                    <input
                      autoComplete="off"
                      value={username}
                      disabled={busy}
                      onChange={(e) => setUsername(e.target.value)}
                    />
                  </Field>
                  <Field label="Other file password">
                    <input
                      type="password"
                      autoComplete="off"
                      value={password}
                      disabled={busy}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </Field>
                </div>
              )}
              <button
                type="submit"
                className="button primary"
                disabled={!file || (!plain && (!username.trim() || !password)) || busy}
              >
                {busy ? <Busy>Opening comparison…</Busy> : 'Open for comparison'}
              </button>
            </>
          )}
        </form>
        <Notice error>{error}</Notice>
        {incoming && (
          <>
            <Notice>
              {incoming.name} opened for comparison. This snapshot is discarded when you close the
              dialog.
            </Notice>
            {incoming.id === vault.db.id && (
              <Notice>
                These files are copies of the same inventory. Their stock may represent the same
                physical parts.
              </Notice>
            )}
            <nav className="tabs" aria-label="Comparison views">
              {['Parts', 'Project availability'].map((t) => (
                <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
                  {t}
                </button>
              ))}
            </nav>
            {tab === 'Parts' ? (
              <>
                <p>
                  Matches use part numbers, including supplier identities. Check ratings and pinout
                  before substituting a part. Similar names or values alone are not matched.
                </p>
                <div className="comparison-controls">
                  <Field label="Search comparison">
                    <input
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        setLimit(100);
                      }}
                    />
                  </Field>
                  <Field label="Show comparison rows">
                    <select
                      value={filter}
                      onChange={(e) => {
                        setFilter(e.target.value);
                        setLimit(100);
                      }}
                    >
                      <option value="all">All ({rows.length})</option>
                      {['match', 'review', 'missing', 'unidentified', 'other'].map((s) => (
                        <option key={s} value={s}>
                          {labels[s]} ({rows.filter((r) => r.status === s).length})
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                <div
                  className="comparison-table-wrap"
                  tabIndex={0}
                  role="region"
                  aria-label="Inventory comparison table"
                >
                  <table className="comparison-table">
                    <thead>
                      <tr>
                        <th>Current: {vault.name}</th>
                        <th>Other: {incoming.name}</th>
                        <th>Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.slice(0, limit).map((r) => (
                        <tr key={r.id}>
                          <td>
                            <Part component={r.current} />
                          </td>
                          <td>
                            {r.candidates.length
                              ? r.candidates.map((c) => <Part key={c.id} component={c} />)
                              : '—'}
                          </td>
                          <td>
                            <strong>{labels[r.status]}</strong>
                            {r.reasons.map((reason, i) => (
                              <p key={i}>{reason}</p>
                            ))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="muted">
                  Showing {Math.min(limit, shown.length)} of {shown.length} rows.
                </p>
                {shown.length > limit && (
                  <button className="button" onClick={() => setLimit(limit + 100)}>
                    Show 100 more
                  </button>
                )}
              </>
            ) : (
              <>
                <div className="comparison-controls">
                  <Field label="Saved project">
                    <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                      <option value="">Choose a project…</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Build quantity">
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={boards}
                      onChange={(e) => setBoards(e.target.value)}
                    />
                  </Field>
                </div>
                {!projects.length && (
                  <Notice>
                    Save a project in Library tools → Project BOMs first, then compare its
                    requirements here.
                  </Notice>
                )}
                {plan && (
                  <>
                    <p>
                      Repeated parts are counted together across the whole BOM. Approximate stock
                      needs a physical count. This check does not reserve or consume parts.
                    </p>
                    <div className="comparison-controls comparison-summary">
                      <div>
                        <strong>Current: {vault.name}</strong>
                        <p>
                          {plan.canBuild.current
                            ? 'All included requirements available'
                            : 'Missing stock or review needed'}
                        </p>
                      </div>
                      <div>
                        <strong>Other: {incoming.name}</strong>
                        <p>
                          {plan.canBuild.other
                            ? 'All included requirements available'
                            : 'Missing stock or review needed'}
                        </p>
                      </div>
                    </div>
                    <Notice error>{plan.errors.join(' ')}</Notice>
                    <div
                      className="comparison-table-wrap"
                      tabIndex={0}
                      role="region"
                      aria-label="Project availability table"
                    >
                      <table className="comparison-table">
                        <thead>
                          <tr>
                            <th>BOM requirement</th>
                            <th>Current inventory</th>
                            <th>Other inventory</th>
                          </tr>
                        </thead>
                        <tbody>
                          {plan.rows.map((r) => (
                            <tr key={r.row.id}>
                              <td>
                                <strong>{r.row.references || `Line ${r.row.rowNumber}`}</strong>
                                <p>{r.row.value || r.row.mpn}</p>
                                <small>
                                  {r.skipped
                                    ? 'Excluded'
                                    : `Need ${Number.isSafeInteger(r.needed) && r.needed > 0 ? r.needed : '—'}`}
                                </small>
                              </td>
                              <td>
                                {r.skipped ? 'Excluded' : <Availability result={r.current} />}
                              </td>
                              <td>{r.skipped ? 'Excluded' : <Availability result={r.other} />}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
