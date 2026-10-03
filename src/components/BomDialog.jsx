import { useMemo, useRef, useState } from 'react';
import { Upload, ClipboardList, Check, Download, AlertTriangle, Save, Plus } from 'lucide-react';
import { Modal, Field, Notice, Busy } from './common';
import { readFile, download } from '../lib/storage';
import { LEVELS, stockLabel } from '../lib/model';
import {
  BOM_FIELDS,
  readBom,
  mapBomRows,
  createBomMatcher,
  candidateFor,
  reviewBom,
} from '../lib/bom';

const describe = (c) =>
  `${c.name} · ${c.mpn || c.supplierPart || c.package || 'no part number'} · ${stockLabel(c)}${c.location ? ` · ${c.location}` : ''}`;
const amount = (stock) => (stock.mode === 'exact' ? `${stock.count} pcs` : stock.level);

export default function BomDialog({ db, components, onClose, onSaveProject, onApply }) {
  const [tab, setTab] = useState('Import BOM'),
    [workbook, setWorkbook] = useState(null),
    [bytes, setBytes] = useState(null),
    [filename, setFilename] = useState('');
  const [mapping, setMapping] = useState({}),
    [name, setName] = useState(''),
    [boards, setBoards] = useState('1');
  const [project, setProject] = useState(null),
    [stage, setStage] = useState('match'),
    [plan, setPlan] = useState(null),
    [adjustments, setAdjustments] = useState({});
  const [search, setSearch] = useState({}),
    [limit, setLimit] = useState(50),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [receipt, setReceipt] = useState(null);
  const buildId = useRef(crypto.randomUUID()),
    applying = useRef(false);
  const matcher = useMemo(() => createBomMatcher(components), [components]);
  const review = useMemo(
    () => (project ? reviewBom(project, components, boards, adjustments) : null),
    [project, components, boards, adjustments],
  );
  const suggestions = useMemo(
    () =>
      project ? Object.fromEntries(project.rows.map((r) => [r.id, matcher.candidates(r)])) : {},
    [project, matcher],
  );
  const projects = db.records('project').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const builds = db.records('build').sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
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
  const resetBuild = (p) => {
    setProject({ ...structuredClone(p), rows: p.rows.map((r) => ({ ...r, approved: false })) });
    setStage('match');
    setPlan(null);
    setReceipt(null);
    setAdjustments({});
    setSearch({});
    setLimit(50);
    setError('');
    setNotice('');
    buildId.current = crypto.randomUUID();
  };
  const updateRow = (id, patch) =>
    setProject((p) => ({
      ...p,
      rows: p.rows.map((r) => (r.id === id ? { ...r, approved: false, ...patch } : r)),
    }));
  const adjust = (id, patch) => setAdjustments((a) => ({ ...a, [id]: { ...a[id], ...patch } }));
  const load = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    action(async () => {
      const data = await readFile(file, 20 * 1024 * 1024);
      const wb = readBom(data, file.name);
      setBytes(data);
      setFilename(file.name);
      setWorkbook(wb);
      setMapping(wb.mapping);
      setName(file.name.replace(/\.[^.]+$/, ''));
    });
    e.target.value = '';
  };
  const reread = (sheet, row) =>
    action(async () => {
      const wb = readBom(bytes, filename, sheet, row);
      setWorkbook(wb);
      setMapping(wb.mapping);
    });
  const begin = () => {
    const rows = mapBomRows(workbook.rows, mapping).map((r) => ({
      ...r,
      componentId: matcher.select(r),
    }));
    resetBuild({
      id: crypto.randomUUID(),
      kind: 'project',
      name: name.trim(),
      sourceName: filename,
      rows,
    });
  };
  const apply = () =>
    action(async () => {
      if (applying.current) return;
      applying.current = true;
      try {
        const result = await onApply(project, plan, buildId.current);
        setProject(result.project);
        setReceipt(result.receipt);
        setStage('receipt');
        if (result.saveError)
          setError(
            `Stock was changed in memory, but saving failed: ${result.saveError} Export your vault now. Do not apply this build again.`,
          );
      } finally {
        applying.current = false;
      }
    });
  const abandon = () => {
    setProject(null);
    setReceipt(null);
    setPlan(null);
    setError('');
    setNotice('');
    setTab('Saved projects');
  };
  return (
    <Modal
      title="Project BOMs"
      subtitle="Match your bill of materials, review stock, then deduct the parts you use."
      wide
      className="bom-modal"
      onClose={busy ? () => {} : onClose}
    >
      {!project && !receipt && (
        <nav className="tabs">
          {['Import BOM', 'Saved projects', 'Build history'].map((t) => (
            <button
              key={t}
              className={tab === t ? 'active' : ''}
              onClick={() => {
                setTab(t);
                setError('');
              }}
            >
              {t}
            </button>
          ))}
        </nav>
      )}
      <div className="modal-body bom-body">
        {!project && !receipt && tab === 'Import BOM' && (
          <>
            <label className="dropzone">
              <Upload size={26} />
              <strong>{filename || 'Choose a KiCad, Altium, or other BOM export'}</strong>
              <span>CSV, TSV, XLSX, XLS, or KiCad XML netlist · max 20 MB / 2,000 lines</span>
              <input
                className="sr-only"
                type="file"
                accept=".csv,.tsv,.xlsx,.xls,.xml"
                onChange={load}
                disabled={busy}
              />
            </label>
            <p className="small muted top-space">
              Export the component BOM from your CAD tool. Native .kicad_sch, .PcbDoc, and .BomDoc
              project files are not BOM exports. No stock changes during import or matching.
            </p>
            {workbook && (
              <>
                <div className="form-grid">
                  <Field label="BOM project name">
                    <input value={name} onChange={(e) => setName(e.target.value)} />
                  </Field>
                  <Field label="Worksheet">
                    <select
                      disabled={workbook.xml}
                      value={workbook.sheet}
                      onChange={(e) => reread(e.target.value)}
                    >
                      {workbook.sheets.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </Field>
                  {!workbook.xml && (
                    <Field label="Header row (first nonblank row = 1)">
                      <input
                        type="number"
                        min="1"
                        value={workbook.headerRow + 1}
                        onChange={(e) =>
                          reread(workbook.sheet, Math.max(0, Number(e.target.value) - 1))
                        }
                      />
                    </Field>
                  )}
                </div>
                <h3>Match the BOM columns</h3>
                <div className="mapping-grid top-space">
                  {Object.entries(BOM_FIELDS).map(([field, label]) => (
                    <Field key={field} label={label}>
                      <select
                        value={mapping[field] || ''}
                        onChange={(e) => setMapping((m) => ({ ...m, [field]: e.target.value }))}
                      >
                        <option value="">Not provided</option>
                        {workbook.headers.map((h) => (
                          <option key={h}>{h}</option>
                        ))}
                      </select>
                    </Field>
                  ))}
                </div>
                <Notice>
                  Map quantities per board/build. If your export already includes a production
                  quantity, use a build multiplier of 1. Without a quantity column, ICit2 counts
                  designators such as R1–R3 (write ranges with a hyphen). DNP and excluded lines
                  start unchecked.
                </Notice>
                <button
                  className="button primary"
                  disabled={busy || !name.trim() || !workbook.rows.length}
                  onClick={begin}
                >
                  <ClipboardList size={17} />
                  Match inventory
                </button>
              </>
            )}
          </>
        )}
        {!project && !receipt && tab === 'Saved projects' && (
          <>
            <p className="muted">
              Reuse saved part selections for another build. Stock and warnings are checked again
              each time.
            </p>
            {projects.map((p) => (
              <article key={p.id} className="bom-saved">
                <div>
                  <h3>{p.name}</h3>
                  <p>
                    {p.rows.length} BOM lines · {p.sourceName}
                  </p>
                  <small>Saved {new Date(p.updatedAt).toLocaleString()}</small>
                </div>
                <button className="button secondary" onClick={() => resetBuild(p)}>
                  Open project
                </button>
              </article>
            ))}
            {!projects.length && (
              <div className="empty-state">
                <ClipboardList size={32} />
                <h3>No BOM projects yet.</h3>
                <p>Import a BOM, then save the project or apply a build.</p>
                <button className="button primary" onClick={() => setTab('Import BOM')}>
                  Import BOM
                </button>
              </div>
            )}
          </>
        )}
        {!project && !receipt && tab === 'Build history' && (
          <>
            <p className="muted">
              Receipts record applied deductions and excluded lines. They stay inside the encrypted
              inventory.
            </p>
            {builds.map((b) => (
              <article key={b.id} className="bom-saved">
                <div>
                  <h3>{b.name}</h3>
                  <p>
                    {b.lines.reduce((n, l) => n + l.quantity, 0)} pieces used ·{' '}
                    {new Date(b.occurredAt).toLocaleString()}
                  </p>
                </div>
                <button
                  className="button secondary"
                  onClick={() => {
                    setReceipt(b);
                    setStage('receipt');
                  }}
                >
                  View receipt
                </button>
              </article>
            ))}
            {!builds.length && <Notice>No builds have been applied yet.</Notice>}
          </>
        )}
        {project && stage === 'match' && (
          <>
            <div className="bom-project-header">
              <Field label="Project name">
                <input
                  value={project.name}
                  onChange={(e) => setProject((p) => ({ ...p, name: e.target.value }))}
                />
              </Field>
              <Field label="Number of boards / builds">
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={boards}
                  onChange={(e) => setBoards(e.target.value)}
                />
              </Field>
              <span className="small muted">
                {project.sourceName}
                <br />
                {project.rows.filter((r) => !r.skip).length} included / {project.rows.length} lines
              </span>
            </div>
            <Notice>
              Only a unique, conflict-free part-number match is preselected. Other suggestions need
              your choice. Matching names does not establish electrical interchangeability.
            </Notice>
            <div className="bom-line-list">
              {review.rows.slice(0, limit).map(({ row, errors, warnings, needed }) => {
                const ranked = suggestions[row.id] || [];
                let options = search[row.id]
                  ? matcher.search(search[row.id]).map((c) => candidateFor(row, c))
                  : ranked;
                const selected = components.find((c) => c.id === row.componentId);
                if (selected && !options.some((o) => o.component.id === selected.id))
                  options = [candidateFor(row, selected), ...options];
                return (
                  <article
                    key={row.id}
                    className={`bom-line ${row.skip ? 'excluded' : errors.length ? 'has-errors' : ''}`}
                  >
                    <div className="bom-line-heading">
                      <label className="check-label">
                        <input
                          type="checkbox"
                          aria-label={`Include BOM line ${row.rowNumber}`}
                          checked={!row.skip}
                          onChange={(e) => updateRow(row.id, { skip: !e.target.checked })}
                        />
                        <strong>{row.references || `Line ${row.rowNumber}`}</strong>
                        <span>{row.value || row.mpn || row.supplierPart || 'Unnamed part'}</span>
                      </label>
                      {row.dnp && <span className="badge warning">DNP / excluded in source</span>}
                      <span className="small muted">Line {row.rowNumber}</span>
                    </div>
                    {!row.skip && (
                      <>
                        <div className="bom-source small">
                          {row.mpn && (
                            <span>
                              MPN: <b>{row.mpn}</b>
                            </span>
                          )}
                          {row.supplierPart && (
                            <span>
                              {row.supplier || 'Supplier'}: <b>{row.supplierPart}</b>
                            </span>
                          )}
                          {row.manufacturer && <span>{row.manufacturer}</span>}
                          {row.package && <span>{row.package}</span>}
                        </div>
                        <div className="bom-row-fields">
                          <Field label="References">
                            <input
                              aria-label={`References for BOM line ${row.rowNumber}`}
                              value={row.references}
                              onChange={(e) => updateRow(row.id, { references: e.target.value })}
                            />
                          </Field>
                          <Field label="Per build">
                            <input
                              aria-label={`Quantity for BOM line ${row.rowNumber}`}
                              type="number"
                              min="1"
                              step="1"
                              value={row.quantity}
                              onChange={(e) => updateRow(row.id, { quantity: e.target.value })}
                            />
                          </Field>
                          <div className="bom-needed">
                            <strong>{Number.isSafeInteger(needed) ? needed : '—'}</strong>
                            <span>pieces needed</span>
                          </div>
                        </div>
                        <div className="bom-match-fields">
                          <Field label="Find another inventory part">
                            <input
                              aria-label={`Search inventory for BOM line ${row.rowNumber}`}
                              value={search[row.id] || ''}
                              placeholder="Search name, part number, or value…"
                              onChange={(e) =>
                                setSearch((s) => ({ ...s, [row.id]: e.target.value }))
                              }
                            />
                          </Field>
                          <Field label="Inventory part to consume">
                            <select
                              aria-label={`Match for BOM line ${row.rowNumber}`}
                              value={row.componentId}
                              onChange={(e) => updateRow(row.id, { componentId: e.target.value })}
                            >
                              <option value="">Choose a match…</option>
                              {options.map((o) => (
                                <option key={o.component.id} value={o.component.id}>
                                  {describe(o.component)} — {o.reason}
                                </option>
                              ))}
                            </select>
                          </Field>
                        </div>
                        {!selected && ranked.length > 0 && (
                          <p className="bom-best small">
                            {ranked.filter((c) => c.exact).length > 1
                              ? 'Multiple inventory entries match this identifier. Choose the part and storage bin to use.'
                              : `Best suggestion: ${ranked[0].component.name} — ${ranked[0].reason}.`}
                          </p>
                        )}
                        {!ranked.length && !selected && (
                          <p className="bom-issue error-text">
                            No close match found. Search your inventory manually, add the missing
                            part first, or exclude this line.
                          </p>
                        )}
                        {warnings.length > 0 && (
                          <>
                            <ul className="bom-issues warnings">
                              {warnings.map((w, i) => (
                                <li key={i}>
                                  <AlertTriangle size={14} />
                                  {w}
                                </li>
                              ))}
                            </ul>
                            {selected && (
                              <label className="check-label">
                                <input
                                  type="checkbox"
                                  aria-label={`Confirm match for BOM line ${row.rowNumber}`}
                                  checked={!!row.approved}
                                  onChange={(e) =>
                                    updateRow(row.id, { approved: e.target.checked })
                                  }
                                />
                                I checked this match and accept the listed differences for this
                                build.
                              </label>
                            )}
                          </>
                        )}
                        {errors.length > 0 && (
                          <ul className="bom-issues errors">
                            {errors.map((e, i) => (
                              <li key={i}>{e}</li>
                            ))}
                          </ul>
                        )}
                      </>
                    )}
                  </article>
                );
              })}
            </div>
            {project.rows.length > limit && (
              <button
                className="button secondary load-more"
                onClick={() => setLimit((n) => n + 50)}
              >
                Show 50 more lines
              </button>
            )}
            {review.deductions.some((d) => d.beforeStock.mode === 'level') && (
              <section className="bom-approx">
                <h3>Resolve approximate stock</h3>
                <p className="muted small">
                  A level cannot be subtracted as a number. Count the actual stock, or verify enough
                  parts are available and choose the level left afterward.
                </p>
                {review.deductions
                  .filter((d) => d.beforeStock.mode === 'level')
                  .map((d) => (
                    <div className="bom-approx-part" key={d.componentId}>
                      <h4>
                        {d.componentName} · {d.quantity} needed · currently {d.beforeStock.level}
                      </h4>
                      <div className="bom-match-fields">
                        <Field label="How to update stock">
                          <select
                            aria-label={`Stock handling for ${d.componentName}`}
                            value={adjustments[d.componentId]?.mode || ''}
                            onChange={(e) =>
                              adjust(d.componentId, { mode: e.target.value, checked: false })
                            }
                          >
                            <option value="">Choose how to handle this stock…</option>
                            <option value="count">Enter a verified current count</option>
                            <option value="level">Set the remaining level manually</option>
                          </select>
                        </Field>
                        {adjustments[d.componentId]?.mode === 'count' && (
                          <Field label="Verified count before this build">
                            <input
                              aria-label={`Verified count for ${d.componentName}`}
                              type="number"
                              min="0"
                              step="1"
                              value={adjustments[d.componentId]?.count ?? ''}
                              onChange={(e) => adjust(d.componentId, { count: e.target.value })}
                            />
                          </Field>
                        )}
                        {adjustments[d.componentId]?.mode === 'level' && (
                          <Field label="Remaining level after this build">
                            <select
                              aria-label={`Remaining level for ${d.componentName}`}
                              value={adjustments[d.componentId]?.level || ''}
                              onChange={(e) => adjust(d.componentId, { level: e.target.value })}
                            >
                              <option value="">Select the remaining level…</option>
                              {LEVELS.map((l) => (
                                <option key={l}>{l}</option>
                              ))}
                            </select>
                          </Field>
                        )}
                      </div>
                      {adjustments[d.componentId]?.mode === 'level' && (
                        <label className="check-label">
                          <input
                            type="checkbox"
                            aria-label={`Enough stock verified for ${d.componentName}`}
                            checked={!!adjustments[d.componentId]?.checked}
                            onChange={(e) => adjust(d.componentId, { checked: e.target.checked })}
                          />
                          I physically checked there are at least {d.quantity} pieces available.
                        </label>
                      )}
                    </div>
                  ))}
              </section>
            )}
            {review.deductions.some((d) => d.errors.length) && (
              <div className="notice error">
                <strong>Stock needs attention</strong>
                <ul>
                  {review.deductions.flatMap((d) =>
                    d.errors.map((e, i) => (
                      <li key={`${d.componentId}-${i}`}>
                        {d.componentName}: {e}
                      </li>
                    )),
                  )}
                </ul>
              </div>
            )}
            {(!Number.isSafeInteger(Number(boards)) || Number(boards) < 1) && (
              <Notice error>Build quantity must be a positive whole number.</Notice>
            )}
            {!project.name.trim() && <Notice error>Give the project a name.</Notice>}
            {!review.deductions.length && (
              <Notice error>Include at least one matched BOM line.</Notice>
            )}
            <div className="bom-review-summary" aria-live="polite">
              {review.errors.length
                ? `${review.errors.length} issues must be resolved before deduction.`
                : 'Ready to preview deductions.'}{' '}
              {review.skippedRows.length} lines excluded.
            </div>
          </>
        )}
        {project && stage === 'preview' && plan && (
          <>
            <div className="section-intro">
              <h3>
                {project.name} · {plan.boards} build{plan.boards === 1 ? '' : 's'}
              </h3>
              <p>
                These deductions are combined across all BOM lines using the same inventory part.
                Nothing has been deducted yet.
              </p>
            </div>
            <div className="table-scroll">
              <table className="bom-summary-table">
                <thead>
                  <tr>
                    <th>Inventory component</th>
                    <th>Before</th>
                    <th>Used</th>
                    <th>After</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.deductions.map((d) => (
                    <tr key={d.componentId}>
                      <td>
                        <strong>{d.componentName}</strong>
                        <small>{d.rows.map((r) => r.references || r.value).join(' · ')}</small>
                      </td>
                      <td>{amount(d.beforeStock)}</td>
                      <td>−{d.quantity}</td>
                      <td>
                        <strong>{amount(d.afterStock)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {plan.warnings.length > 0 && (
              <details className="bom-warnings" open>
                <summary>{plan.warnings.length} reviewed warnings / stock notes</summary>
                <ul>
                  {plan.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </details>
            )}
            {plan.skippedRows.length > 0 && (
              <Notice>
                Excluded from deduction:{' '}
                {plan.skippedRows
                  .map((r) => r.references || r.value || `Line ${r.rowNumber}`)
                  .join(', ')}
                .
              </Notice>
            )}
            <Notice>
              Apply once when you take the parts for this build. A receipt is saved with the project
              inside your encrypted inventory.
            </Notice>
          </>
        )}
        {stage === 'receipt' && receipt && (
          <>
            <div className="bom-receipt">
              <Check size={28} />
              <div>
                <h3>{receipt.name}</h3>
                <p>
                  {receipt.lines.reduce((n, d) => n + d.quantity, 0)} pieces recorded as used ·{' '}
                  {new Date(receipt.occurredAt).toLocaleString()}
                </p>
                <small>Build ID: {receipt.id}</small>
              </div>
            </div>
            <div className="table-scroll">
              <table className="bom-summary-table">
                <thead>
                  <tr>
                    <th>Component</th>
                    <th>Before</th>
                    <th>Used</th>
                    <th>After</th>
                  </tr>
                </thead>
                <tbody>
                  {receipt.lines.map((d) => (
                    <tr key={d.componentId}>
                      <td>{d.componentName}</td>
                      <td>{amount(d.beforeStock)}</td>
                      <td>−{d.quantity}</td>
                      <td>{amount(d.afterStock)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="small muted top-space">
              {receipt.skippedRows.length} BOM lines were excluded. This receipt describes the
              applied build; current inventory may have changed afterward.
            </p>
            <button
              className="button secondary top-space"
              onClick={() =>
                download(
                  JSON.stringify(receipt, null, 2),
                  'icit2-build-receipt.json',
                  'application/json',
                )
              }
            >
              <Download size={16} />
              Export readable receipt
            </button>
            <p className="small muted">Receipt exports are unencrypted.</p>
          </>
        )}
        <Notice>{notice}</Notice>
        <Notice error>{error}</Notice>
      </div>
      <footer className="modal-footer">
        {(project || receipt) && (
          <button className="button secondary" disabled={busy} onClick={abandon}>
            Project list
          </button>
        )}
        <span className="spacer" />
        {project && stage === 'match' && (
          <>
            <button
              className="button secondary"
              disabled={busy || !project.name.trim()}
              onClick={() =>
                action(async () => {
                  const saved = await onSaveProject(project);
                  setProject(saved);
                  setNotice('BOM project saved. No stock was deducted.');
                })
              }
            >
              <Save size={16} />
              Save project
            </button>
            <button
              className="button primary"
              disabled={busy || !!review.errors.length}
              onClick={() => {
                setPlan(review);
                setStage('preview');
                setError('');
                setNotice('');
              }}
            >
              Preview deduction
            </button>
          </>
        )}
        {project && stage === 'preview' && (
          <>
            <button className="button secondary" disabled={busy} onClick={() => setStage('match')}>
              Back to matching
            </button>
            <button className="button primary" disabled={busy} onClick={apply}>
              {busy ? (
                <Busy />
              ) : (
                <>
                  <Check size={16} />
                  Apply stock deduction
                </>
              )}
            </button>
          </>
        )}
        {stage === 'receipt' && project && (
          <button className="button secondary" disabled={busy} onClick={() => resetBuild(project)}>
            <Plus size={16} />
            Start another build
          </button>
        )}
        {(!project || stage === 'receipt') && (
          <button className="button secondary" disabled={busy} onClick={onClose}>
            Done
          </button>
        )}
      </footer>
    </Modal>
  );
}
