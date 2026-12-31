import { useEffect, useMemo, useRef, useState } from 'react';
import { Upload, FileSpreadsheet, Link, Check, Download, Trash2 } from 'lucide-react';
import { Modal, Field, Notice, Busy } from './common';
import { IMPORT_FIELDS, readWorkbook, mapImportRows, importIndex } from '../lib/importers';
import { fetchCategoryFor, fetchSupplier, parseSupplierHTML } from '../lib/suppliers';
import { fetchSupplierImage } from '../lib/supplier-images';
import { readFile, download } from '../lib/storage';
import { CATEGORIES, validateComponent } from '../lib/model';
import { importIdentity, inspectImport, detectedOrder } from '../lib/import-history';

export default function ImportDialog({
  existing,
  history,
  onImport,
  onRemoveHistory,
  onDraft,
  onClose,
}) {
  const [identity, setIdentity] = useState(null),
    [orderReference, setOrderReference] = useState(''),
    [differentOrder, setDifferentOrder] = useState(false),
    [acknowledgeExisting, setAcknowledgeExisting] = useState(false);
  const [removingHistory, setRemovingHistory] = useState(null),
    [historyMessage, setHistoryMessage] = useState('');
  const check = useMemo(
    () => inspectImport(identity, orderReference, history, differentOrder),
    [identity, orderReference, history, differentOrder],
  );
  const matchingHistory = new Set(check.receipts.map((r) => r.id));
  const processed = (row, index) =>
    check.used.has(identity?.keys[index]) ||
    check.usedRowNumbers.has(row.rowNumber) ||
    check.usedSources.has(identity?.sourceKeys[index]) ||
    check.usedBases.has(identity?.bases[index]);
  const eligible = (rows) =>
    rows?.filter((r, i) => r.selected && !r.error && !processed(r, i)) || [];
  const submitImport = async (registerOnly = false, options = {}) => {
    setBusy(true);
    setError('');
    try {
      await onImport({
        rows,
        identity,
        orderReference,
        differentOrder,
        duplicateMode: options.duplicateMode ?? duplicates,
        acknowledgeExisting: options.acknowledgeExisting ?? acknowledgeExisting,
        registerOnly,
      });
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };
  const [tab, setTab] = useState('Spreadsheet'),
    [workbook, setWorkbook] = useState(null),
    [source, setSource] = useState(null),
    [filename, setFilename] = useState('');
  const [mapping, setMapping] = useState({}),
    [supplier, setSupplier] = useState('LCSC'),
    [rows, setRows] = useState(null),
    [duplicates, setDuplicates] = useState('skip');
  const [url, setUrl] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [fetchProgress, setFetchProgress] = useState(''),
    [fetchingCategories, setFetchingCategories] = useState(false);
  const removeHistory = async (receipt) => {
    setBusy(true);
    setError('');
    setHistoryMessage('');
    try {
      await onRemoveHistory(receipt.id);
      setRemovingHistory(null);
      setAcknowledgeExisting(false);
      setDifferentOrder(false);
      setHistoryMessage(
        `Removed “${receipt.orderReference || receipt.filename}” from import history. Components and stock are unchanged.`,
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const cancelFetch = useRef(false);
  useEffect(
    () => () => {
      cancelFetch.current = true;
    },
    [],
  );
  const fetchCategories = async () => {
    cancelFetch.current = false;
    setBusy(true);
    setFetchingCategories(true);
    setError('');
    const selected = eligible(rows);
    let completed = 0,
      found = 0;
    for (const row of selected) {
      if (cancelFetch.current) break;
      setFetchProgress(
        `Fetching category ${completed + 1} of ${selected.length}: ${row.component.name}`,
      );
      try {
        const result = await fetchCategoryFor(row.component);
        if (cancelFetch.current) break;
        setRows((current) =>
          current.map((r) =>
            r.component.id === row.component.id
              ? {
                  ...r,
                  categoryFetchNote: 'Category fetched — review before import.',
                  component: {
                    ...r.component,
                    category: result.category,
                    categoryOrigin: result.categoryOrigin,
                    attributes: [
                      ...r.component.attributes.filter((a) => a.name !== 'Supplier category'),
                      result.attribute,
                    ],
                  },
                }
              : r,
          ),
        );
        found++;
      } catch (e) {
        if (cancelFetch.current) break;
        setRows((current) =>
          current.map((r) =>
            r.component.id === row.component.id ? { ...r, categoryFetchNote: e.message } : r,
          ),
        );
      }
      completed++;
    }
    setFetchProgress(
      `${cancelFetch.current ? 'Stopped. ' : ''}${found} categories fetched from ${completed} checked rows. Review the categories below; other fields and owned quantities are unchanged.`,
    );
    setFetchingCategories(false);
    setBusy(false);
  };
  const existingIndex = useMemo(() => importIndex(existing), [existing]);
  const duplicateCount = useMemo(
    () => rows?.filter((r) => existingIndex.has(r.component)).length || 0,
    [rows, existingIndex],
  );
  const selectedRows = eligible(rows);
  const selectedDuplicateCount = selectedRows.filter((r) => existingIndex.has(r.component)).length;
  const repeated = new Set();
  const orderIndex = importIndex();
  for (const row of selectedRows) {
    if (orderIndex.has(row.component)) repeated.add(row);
    else if (duplicates !== 'skip' || !existingIndex.has(row.component))
      orderIndex.add(row.component);
  }
  const allSelectedSkipped =
    duplicates === 'skip' &&
    selectedRows.length > 0 &&
    selectedDuplicateCount === selectedRows.length;
  const updatePreview = (index, update, field) =>
    setRows((current) =>
      current.map((row, i) => {
        if (i !== index) return row;
        const component = update(row.component);
        let error =
          /Invalid (?:.*URL|stock level)/.test(row.error) ||
          (field !== 'count' && row.error.startsWith('Invalid quantity'))
            ? row.error
            : '';
        try {
          validateComponent(component);
        } catch (e) {
          error ||= e.message;
        }
        return { ...row, component, error, selected: error ? false : row.selected || !!row.error };
      }),
    );
  const load = async (e) => {
    if (!e.target.files[0]) return;
    setError('');
    setBusy(true);
    setRows(null);
    setIdentity(null);
    setWorkbook(null);
    setDifferentOrder(false);
    setAcknowledgeExisting(false);
    setFetchProgress('');
    try {
      const file = e.target.files[0],
        bytes = await readFile(file, 20 * 1024 * 1024);
      const wb = readWorkbook(bytes);
      setSource(bytes);
      setFilename(file.name);
      setWorkbook(wb);
      setMapping(wb.mapping);
      setOrderReference(detectedOrder(wb));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const reread = (sheet, row) => {
    try {
      setFetchProgress('');
      const wb = readWorkbook(source, sheet, row);
      setWorkbook(wb);
      setMapping(wb.mapping);
      setRows(null);
      setIdentity(null);
      setOrderReference(detectedOrder(wb));
      setDifferentOrder(false);
      setAcknowledgeExisting(false);
    } catch (e) {
      setError(e.message);
    }
  };
  const extract = async (html) => {
    setBusy(true);
    setError('');
    try {
      const result = html ? parseSupplierHTML(html, url) : await fetchSupplier(url);
      const data = result.component.supplierData[result.component.supplier];
      const { image, files } = await fetchSupplierImage(data);
      data.image = image;
      if (image.error) result.warnings.push(`Image download failed: ${image.error}`);
      onDraft(result.component, result.warnings.join(' '), files);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Bring your components in"
      subtitle="Review every import before it joins your library."
      onClose={busy ? () => {} : onClose}
      wide
    >
      <nav className="tabs">
        {['Spreadsheet', 'Supplier link', 'Import history'].map((t) => (
          <button
            key={t}
            disabled={busy}
            className={tab === t ? 'active' : ''}
            onClick={() => setTab(t)}
          >
            {t === 'Spreadsheet' ? <FileSpreadsheet size={16} /> : <Link size={16} />} {t}
          </button>
        ))}
      </nav>
      <div className="modal-body">
        {fetchingCategories && (
          <div className="button-row">
            <Busy>{fetchProgress}</Busy>
            <button
              className="button secondary"
              onClick={() => {
                cancelFetch.current = true;
                setFetchProgress('Stopping after the current request…');
              }}
            >
              Stop fetching
            </button>
          </div>
        )}
        {!fetchingCategories && <Notice>{fetchProgress}</Notice>}
        <Notice>{historyMessage}</Notice>
        {tab === 'Spreadsheet' ? (
          <fieldset className="import-fields" disabled={busy}>
            <label className="dropzone">
              <Upload size={27} />
              <strong>{filename || 'Choose your LCSC Excel list'}</strong>
              <span>XLSX, XLS, or CSV · up to 20 MB · 20,000 rows</span>
              <input className="sr-only" type="file" accept=".xlsx,.xls,.csv" onChange={load} />
            </label>
            <button
              className="text-button top-space"
              onClick={() =>
                download(
                  'Manufacturer Part Number,Manufacturer,LCSC Part Number,Package,Quantity,Description\nNE555DR,Texas Instruments,C7593,SOIC-8,10,Precision timer\n',
                  'icit2-import-template.csv',
                  'text/csv',
                )
              }
            >
              <Download size={14} />
              Download example CSV
            </button>
            {workbook && (
              <>
                <div className="form-grid top-space">
                  <Field label="Worksheet">
                    <select value={workbook.sheet} onChange={(e) => reread(e.target.value)}>
                      {workbook.sheets.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </Field>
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
                  <Field label="Supplier">
                    <select
                      value={supplier}
                      onChange={(e) => {
                        setSupplier(e.target.value);
                        setRows(null);
                        setIdentity(null);
                        setDifferentOrder(false);
                        setAcknowledgeExisting(false);
                      }}
                    >
                      {['LCSC', 'Mouser', 'DigiKey', 'Other'].map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="When a part already exists">
                    <select value={duplicates} onChange={(e) => setDuplicates(e.target.value)}>
                      <option value="skip">Skip duplicates</option>
                      <option value="add-stock">Add imported exact quantities</option>
                      <option value="separate">Keep as separate records</option>
                    </select>
                  </Field>
                  <Field label="Order reference (optional)">
                    <input
                      value={orderReference}
                      onChange={(e) => {
                        setOrderReference(e.target.value);
                        setDifferentOrder(false);
                        setAcknowledgeExisting(false);
                      }}
                      placeholder="e.g. LCSC order number"
                    />
                  </Field>
                </div>
                <div className="section-title">
                  <h3>Match your columns</h3>
                  <span className="small muted">{workbook.rows.length} rows found</span>
                </div>
                <div className="mapping-grid">
                  {Object.entries(IMPORT_FIELDS).map(([field, label]) => (
                    <Field key={field} label={label}>
                      <select
                        value={mapping[field] || ''}
                        onChange={(e) => {
                          setMapping((m) => ({ ...m, [field]: e.target.value }));
                          setRows(null);
                          setIdentity(null);
                        }}
                      >
                        <option value="">Do not map</option>
                        {workbook.headers.map((h) => (
                          <option key={h}>{h}</option>
                        ))}
                      </select>
                    </Field>
                  ))}
                </div>
                <p className="small muted">
                  Unmapped columns become searchable attributes. Order quantity is treated as owned
                  quantity only if you map it.
                </p>
                <button
                  className="button secondary"
                  onClick={async () => {
                    setError('');
                    setBusy(true);
                    try {
                      const preview = mapImportRows(workbook.rows, mapping, supplier);
                      const id = await importIdentity(
                        source,
                        workbook,
                        preview,
                        supplier,
                        filename,
                      );
                      setIdentity(id);
                      setRows(preview);
                    } catch (e) {
                      setError(e.message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Preview import
                </button>
                {rows && (
                  <>
                    <Notice>
                      {selectedRows.length} selected · {rows.filter((r) => r.error).length} invalid
                      · {duplicateCount} matching existing parts. Edit names, categories, and owned
                      quantities below; open a component after import to adjust all its fields.
                    </Notice>
                    {repeated.size > 0 && (
                      <Notice>
                        {repeated.size} repeated {repeated.size === 1 ? 'line' : 'lines'} in this
                        order.
                        {duplicates === 'skip' &&
                          ' Skipped lines stay available for a later import. Choose Add quantities to count all selected lines.'}
                      </Notice>
                    )}
                    {check.receipts.length > 0 && (
                      <Notice>
                        <strong>Previously imported order or file.</strong>{' '}
                        {rows.filter(processed).length} rows already recorded; these will not add
                        stock again. Matching history:{' '}
                        {check.receipts
                          .map(
                            (r) =>
                              `${r.orderReference || r.filename} (${new Date(r.importedAt).toLocaleDateString()})`,
                          )
                          .join(', ')}
                        .
                        <div className="button-row top-space">
                          <button
                            className="button secondary"
                            onClick={() => setTab('Import history')}
                          >
                            Review matching history
                          </button>
                        </div>
                      </Notice>
                    )}
                    {check.similar.length > 0 && (
                      <label className="check-label top-space">
                        <input
                          type="checkbox"
                          checked={differentOrder}
                          onChange={(e) => setDifferentOrder(e.target.checked)}
                        />
                        This is a different purchase with identical contents; I provided a new order
                        reference.
                      </label>
                    )}
                    {check.requiresNewOrder && (
                      <Notice error>
                        Enter a new, unique order reference to record a different purchase.
                      </Notice>
                    )}
                    {duplicateCount > 0 && (
                      <>
                        <p className="small muted top-space">
                          These components already exist in your inventory. Add this purchase to
                          their stock, or remember the file without changing quantities.
                        </p>
                        {allSelectedSkipped && (
                          <Notice>
                            “Skip duplicates” would skip every selected row. To import this
                            purchase, use “Add quantities to existing stock” below.
                          </Notice>
                        )}
                        <div className="button-row top-space">
                          <button
                            className="button primary"
                            disabled={!selectedDuplicateCount || check.requiresNewOrder}
                            onClick={() =>
                              submitImport(false, {
                                duplicateMode: 'add-stock',
                                acknowledgeExisting: true,
                              })
                            }
                          >
                            Add quantities to existing stock
                          </button>
                          <button
                            className="button secondary"
                            disabled={!selectedRows.length || check.requiresNewOrder}
                            onClick={() => submitImport(true)}
                          >
                            Remember as already imported
                          </button>
                        </div>
                        <p className="small muted">
                          Adding quantities immediately imports the selected rows: matching parts
                          gain the shown quantities and new parts are created. Exact counts are
                          required for matching parts.
                        </p>
                        {duplicates !== 'skip' && (
                          <label className="check-label top-space">
                            <input
                              type="checkbox"
                              checked={acknowledgeExisting}
                              onChange={(e) => setAcknowledgeExisting(e.target.checked)}
                            />
                            I checked these matching parts belong to a new purchase, not an order
                            already received.
                          </label>
                        )}
                      </>
                    )}
                    <button
                      className="button secondary top-space"
                      disabled={!eligible(rows).length}
                      onClick={fetchCategories}
                    >
                      <Link size={16} />
                      Fetch categories for selected rows
                    </button>
                    <p className="small muted top-space">
                      Reads supplier websites. LCSC part numbers work directly; Mouser and DigiKey
                      need a mapped product URL. Browser restrictions or supplier protection may
                      prevent fetching. You can always select categories manually.
                    </p>
                    <div className="import-table-wrap">
                      <table className="import-table">
                        <thead>
                          <tr>
                            <th>
                              <input
                                aria-label="Select all valid rows"
                                type="checkbox"
                                checked={
                                  rows.some((r, i) => !r.error && !processed(r, i)) &&
                                  rows.every((r, i) => r.error || processed(r, i) || r.selected)
                                }
                                onChange={(e) =>
                                  setRows((rs) =>
                                    rs.map((r, i) => ({
                                      ...r,
                                      selected: !r.error && !processed(r, i) && e.target.checked,
                                    })),
                                  )
                                }
                              />
                            </th>
                            <th>Component</th>
                            <th>Part number</th>
                            <th>Category</th>
                            <th>Owned</th>
                            <th>Review</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.slice(0, 500).map((r, i) => (
                            <tr key={r.rowNumber}>
                              <td>
                                <input
                                  aria-label={`Select row ${r.rowNumber}`}
                                  type="checkbox"
                                  checked={r.selected && !processed(r, i)}
                                  disabled={!!r.error || processed(r, i)}
                                  onChange={(e) =>
                                    setRows((rs) =>
                                      rs.map((x, j) =>
                                        i === j ? { ...x, selected: e.target.checked } : x,
                                      ),
                                    )
                                  }
                                />
                              </td>
                              <td>
                                <input
                                  aria-label={`Row ${r.rowNumber} name`}
                                  value={r.component.name}
                                  onChange={(e) =>
                                    updatePreview(
                                      i,
                                      (c) => ({ ...c, name: e.target.value }),
                                      'name',
                                    )
                                  }
                                />
                              </td>
                              <td>{r.component.mpn || r.component.supplierPart || '—'}</td>
                              <td>
                                <select
                                  aria-label={`Row ${r.rowNumber} category`}
                                  value={r.component.category}
                                  onChange={(e) =>
                                    updatePreview(
                                      i,
                                      (c) => ({
                                        ...c,
                                        category: e.target.value,
                                        categoryOrigin: { mode: 'manual' },
                                      }),
                                      'category',
                                    )
                                  }
                                >
                                  {CATEGORIES.map((c) => (
                                    <option key={c}>{c}</option>
                                  ))}
                                </select>
                                {r.component.attributes.find(
                                  (a) => a.name === 'Supplier category',
                                ) && (
                                  <small className="import-category-source">
                                    {
                                      r.component.attributes.find(
                                        (a) => a.name === 'Supplier category',
                                      ).value
                                    }
                                  </small>
                                )}
                              </td>
                              <td>
                                <input
                                  aria-label={`Row ${r.rowNumber} quantity`}
                                  type="number"
                                  min="0"
                                  placeholder="Unknown"
                                  value={
                                    r.component.stock.mode === 'exact'
                                      ? r.component.stock.count
                                      : ''
                                  }
                                  onChange={(e) =>
                                    updatePreview(
                                      i,
                                      (c) => ({
                                        ...c,
                                        stock: {
                                          ...c.stock,
                                          mode: e.target.value === '' ? 'level' : 'exact',
                                          count: Number(e.target.value),
                                          level: 'Unknown',
                                        },
                                      }),
                                      'count',
                                    )
                                  }
                                />
                              </td>
                              <td>
                                <span className={r.error ? 'text-danger' : 'muted'}>
                                  {r.error ||
                                    (processed(r, i) ? 'Already imported' : '') ||
                                    (repeated.has(r)
                                      ? 'Repeated in this order'
                                      : existingIndex.has(r.component)
                                        ? 'Duplicate'
                                        : 'Ready')}
                                </span>
                                {r.categoryFetchNote && (
                                  <small className="import-category-source">
                                    {r.categoryFetchNote}
                                  </small>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {rows.length > 500 && (
                      <p className="small muted">
                        Preview shows the first 500 rows. All selected valid rows will be imported.
                      </p>
                    )}
                  </>
                )}
              </>
            )}
          </fieldset>
        ) : tab === 'Supplier link' ? (
          <>
            <div className="supplier-logos">
              <span>LCSC</span>
              <span>mouser</span>
              <span>DigiKey</span>
            </div>
            <Field label="Product page URL">
              <input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://www.lcsc.com/product-detail/…"
              />
            </Field>
            <button
              className="button primary top-space"
              disabled={busy || !url.trim()}
              onClick={() => extract()}
            >
              {busy ? (
                <Busy>Fetching product and image…</Busy>
              ) : (
                <>
                  <Link size={17} />
                  Fetch editable draft
                </>
              )}
            </button>
            <Notice>
              We extract public product metadata, specification tables, and file links, and download
              the product image when available. Review it under Files & CAD before saving. Your
              owned quantity starts as Unknown.
            </Notice>
            <div className="fallback-box">
              <h3>Have a saved product page?</h3>
              <p>
                Supplier protection or browser restrictions can prevent fetching. Open the product
                in your browser, save it as HTML, then select that file. Keep its original URL in
                the field above.
              </p>
              <label className="button secondary">
                <Upload size={16} />
                Import saved product HTML
                <input
                  className="sr-only"
                  type="file"
                  accept=".html,.htm"
                  disabled={busy}
                  onChange={async (e) => {
                    if (e.target.files[0]) {
                      try {
                        await readFile(e.target.files[0], 8 * 1024 * 1024);
                        await extract(await e.target.files[0].text());
                      } catch (err) {
                        setError(err.message);
                      }
                    }
                  }}
                />
              </label>
            </div>
          </>
        ) : (
          <>
            <Notice>
              Import history is saved inside this inventory and shared with it. Earlier imports are
              unknown until you register their files. Sync the latest inventory before importing an
              order on another device.
            </Notice>
            <p className="small muted">
              If a record is blocking a purchase incorrectly, remove it from history. This leaves
              your components and stock unchanged and lets you review that purchase again. Other
              matching records still apply.
            </p>
            {!history.length && <p>No imports recorded yet.</p>}
            {[...history]
              .sort(
                (a, b) =>
                  Number(matchingHistory.has(b.id)) - Number(matchingHistory.has(a.id)) ||
                  b.importedAt.localeCompare(a.importedAt),
              )
              .map((r) => (
                <article className="import-receipt" key={r.id}>
                  <strong>{r.orderReference || r.filename}</strong>
                  {matchingHistory.has(r.id) && (
                    <p className="import-history-match">Matches the current spreadsheet</p>
                  )}
                  <p>
                    {r.supplier} · {r.filename} · {r.sheet}
                  </p>
                  <small>
                    {new Date(r.importedAt).toLocaleString()} · {r.lineKeys.length} rows ·{' '}
                    {r.action === 'registered'
                      ? 'Registered without changing stock'
                      : `${r.recordCount} component records imported`}
                  </small>
                  {removingHistory === r.id ? (
                    <div
                      className="import-history-confirm"
                      role="group"
                      aria-label="Confirm history removal"
                    >
                      <p>
                        Remove this import record? Components and owned quantities stay as they are.
                        Importing these rows again can add their quantities a second time.
                      </p>
                      <div className="button-row">
                        <button
                          className="button secondary"
                          disabled={busy}
                          onClick={() => setRemovingHistory(null)}
                        >
                          Keep record
                        </button>
                        <button
                          className="button danger"
                          disabled={busy}
                          onClick={() => removeHistory(r)}
                        >
                          <Trash2 size={16} />
                          Confirm removal
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="button-row top-space">
                      <button
                        className="button secondary"
                        disabled={busy}
                        onClick={() => setRemovingHistory(r.id)}
                      >
                        <Trash2 size={16} />
                        Remove from history
                      </button>
                    </div>
                  )}
                </article>
              ))}
          </>
        )}
        <Notice error>{error}</Notice>
      </div>
      <footer className="modal-footer">
        {tab === 'Import history' && rows && (
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => setTab('Spreadsheet')}
          >
            Back to spreadsheet
          </button>
        )}
        <span className="spacer" />
        <button className="button secondary" disabled={busy} onClick={onClose}>
          Cancel
        </button>
        {tab === 'Spreadsheet' && (
          <button
            className="button primary"
            disabled={
              busy ||
              !selectedRows.length ||
              allSelectedSkipped ||
              check.requiresNewOrder ||
              (duplicates !== 'skip' && selectedDuplicateCount > 0 && !acknowledgeExisting)
            }
            onClick={() => submitImport(false)}
          >
            {busy ? (
              <Busy />
            ) : (
              <>
                <Check size={17} />
                Import selected parts
              </>
            )}
          </button>
        )}
      </footer>
    </Modal>
  );
}
