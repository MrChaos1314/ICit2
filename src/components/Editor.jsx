import { lazy, Suspense, useRef, useState } from 'react';
import {
  Plus,
  Trash2,
  Upload,
  Download,
  Info,
  BookmarkPlus,
  Check,
  Link as LinkIcon,
  RefreshCw,
  Eye,
} from 'lucide-react';
import { Modal, Field, Notice, Busy, External } from './common';
import {
  CATEGORIES,
  LEVELS,
  BUILTIN_PRESETS,
  ATTRIBUTE_HELP,
  ATTACHMENT_KINDS,
  safeUrl,
  validateComponent,
} from '../lib/model';
import { readFile, download } from '../lib/storage';
import { fetchAsset, kicadResources, supplierFor } from '../lib/suppliers';
import { PROVIDERS, cachedSupplier } from '../lib/supplier-refresh';
import SupplierData from './SupplierData';
import { stockWarning, resolveWarning } from '../lib/warnings';
import WarningControls from './WarningControls';
import { supplierCategoryOrigin, preserveRefreshedCategory } from '../lib/categories';
import CountControls from './CountControls';
import { preserveRefreshedImages } from '../lib/supplier-images';
import ImagePreview from './ImagePreview';
import ResourceIcon from './ResourceIcon';
import MediaGallery from './MediaGallery';
import { attachmentKind as detectAttachmentKind } from '../lib/preview/files';
import { cadIdentity, cadMatchFor, mergeCadMatches } from '../lib/kicad-matching';
import CadMatchBadge from './CadMatchBadge';
const KicadMatcher = lazy(() => import('./KicadMatcher'));

export default function Editor({
  initial,
  initialTab = 'Details',
  initialFiles = [],
  db,
  presets,
  onSave,
  onClose,
  onDelete,
  onPreset,
  supplierRefresh,
  onSupplierWarningResolve,
  today,
}) {
  const [localDraft, setDraft] = useState(() => structuredClone(initial));
  const galleryRef = useRef();
  const [previewId, setPreviewId] = useState(null);
  const [tab, setTab] = useState(initialTab),
    [pending, setPending] = useState(initialFiles),
    [removedImages, setRemovedImages] = useState([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [presetName, setPresetName] = useState(''),
    [attachmentKind, setAttachmentKind] = useState('Datasheet');
  const [dataProvider, setDataProvider] = useState(
    PROVIDERS.includes(initial.supplier) ? initial.supplier : 'LCSC',
  );
  const latest = db.records('component').find((c) => c.id === initial.id);
  const draft = preserveRefreshedImages(
    preserveRefreshedCategory(localDraft, initial, latest),
    initial,
    latest,
    removedImages,
  );
  const supplierData = cachedSupplier(
    { ...draft, supplierData: { ...draft.supplierData, ...latest?.supplierData } },
    dataProvider,
  );
  const productLink = draft.links.find(
    (l) =>
      l.kind === 'Product' &&
      (supplierFor(l.url) === draft.supplier ||
        l.label === draft.supplier ||
        l.label === `${draft.supplier} product`),
  );
  const patch = (value) => setDraft((d) => ({ ...d, ...value }));
  const patchStock = (value) => setDraft((d) => ({ ...d, stock: { ...d.stock, ...value } }));
  const allPresets = [...BUILTIN_PRESETS, ...presets];
  const applyPreset = (id) => {
    const p = allPresets.find((p) => p.id === id);
    if (p)
      patch({
        category: p.category,
        categoryOrigin: { mode: 'manual' },
        package: p.package,
        attributes: structuredClone(p.attributes),
        kicad: { symbol: '', footprint: '', status: 'Not checked', ...(p.kicad || {}) },
      });
  };
  const addFiles = async (e) => {
    setBusy(true);
    setError('');
    try {
      const entries = [];
      for (const file of e.target.files)
        entries.push({
          id: crypto.randomUUID(),
          name: file.name,
          mime: file.type || 'application/octet-stream',
          kind: detectAttachmentKind(file.name, file.type, attachmentKind),
          data: await readFile(file, 20 * 1024 * 1024),
        });
      setPending((p) => [...p, ...entries]);
    } catch (err) {
      setError(err.message);
    } finally {
      e.target.value = '';
      setBusy(false);
    }
  };
  const embed = async (url, kind, name, expectedSymbol) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const asset = await fetchAsset(url);
      if (asset.mime.includes('text/html'))
        throw new Error(
          'The link returned a web page. Use a direct file link, or download and attach the file manually.',
        );
      if (
        expectedSymbol &&
        !new TextDecoder().decode(asset.data).includes(`(symbol "${expectedSymbol}"`)
      )
        throw new Error(
          'That symbol was not found in the official library. Check the exact Library:Symbol name.',
        );
      setPending((p) => [
        ...p,
        { ...asset, id: crypto.randomUUID(), name: name || asset.name, kind },
      ]);
      if (kind === 'Footprint' || kind === 'Symbol')
        setDraft((d) => ({
          ...d,
          kicad: { ...d.kicad, status: 'Official library file found — verify pinout' },
        }));
      setNotice(`${name || asset.name} is ready to embed when you save this component.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      await onSave(validateComponent(draft), pending, removedImages);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  const updateAttribute = (i, value) =>
    patch({ attributes: draft.attributes.map((a, j) => (i === j ? { ...a, ...value } : a)) });
  const updateLink = (i, value) =>
    patch({ links: draft.links.map((l, j) => (i === j ? { ...l, ...value } : l)) });
  const existingAttachments = draft.attachmentIds.map((id) => db.attachment(id)).filter(Boolean);
  const resources = kicadResources(draft.kicad || {});
  const reviewMatch = (file, quality) => {
    patch({
      kicad: {
        ...draft.kicad,
        matches: {
          ...draft.kicad?.matches,
          [file.id]: {
            ...draft.kicad?.matches?.[file.id],
            quality,
            verified: quality === 'exact',
            reviewed: true,
            identity: cadIdentity(draft),
            basis:
              quality === 'exact'
                ? 'User verified this file against the part’s datasheet, dimensions and pinout.'
                : quality === 'nearest'
                  ? 'User marked this as the nearest available match; compatibility is not confirmed.'
                  : 'Compatibility has not been assessed.',
          },
        },
      },
    });
  };
  return (
    <Modal
      title={initial.revision ? initial.name : 'Add a component'}
      subtitle={
        initial.revision
          ? 'Specifications, stock, and everything that belongs with this part.'
          : 'Start from a preset, or make it your own.'
      }
      onClose={onClose}
      wide
    >
      <form
        onSubmit={submit}
        className="editor-form"
        onKeyDown={(e) => {
          if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's') return;
          e.preventDefault();
          if (!busy && !e.repeat) e.currentTarget.requestSubmit();
        }}
      >
        <nav className="tabs" aria-label="Component sections">
          {['Details', 'Stock', 'Supplier', 'Attributes', 'Files & CAD', 'Notes'].map((t) => (
            <button
              key={t}
              type="button"
              className={t === tab ? 'active' : ''}
              onClick={() => setTab(t)}
            >
              {t}
              {t === 'Files & CAD' && (
                <span className="tab-count">
                  {draft.links.length + existingAttachments.length + pending.length}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="modal-body editor-body">
          {tab === 'Details' && (
            <>
              <div className="preset-strip">
                <BookmarkPlus size={19} />
                <Field label="Apply a preset">
                  <select
                    aria-label="Apply a preset"
                    defaultValue=""
                    onChange={(e) => applyPreset(e.target.value)}
                  >
                    <option value="">Choose a template…</option>
                    {allPresets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <span>Reusable fields, packages, and explanations.</span>
              </div>
              <div className="form-grid">
                <Field label="Component name *">
                  <input
                    value={draft.name}
                    onChange={(e) => patch({ name: e.target.value })}
                    placeholder="e.g. STM32F103C8T6"
                  />
                </Field>
                <Field label="Manufacturer part number">
                  <input
                    value={draft.mpn}
                    onChange={(e) => patch({ mpn: e.target.value })}
                    placeholder="Exact part number"
                  />
                </Field>
                <Field label="Manufacturer">
                  <input
                    value={draft.manufacturer}
                    onChange={(e) => patch({ manufacturer: e.target.value })}
                  />
                </Field>
                <Field label="Category">
                  <select
                    aria-label="Category"
                    value={draft.category}
                    onChange={(e) =>
                      patch({ category: e.target.value, categoryOrigin: { mode: 'manual' } })
                    }
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                  <span className="small muted">
                    {draft.categoryOrigin?.mode === 'manual'
                      ? 'Your choice is kept during supplier refresh.'
                      : 'Supplier refresh can update this category. Choose one to keep it manually.'}
                  </span>
                  {draft.attributes.find((a) => a.name === 'Supplier category') && (
                    <span className="small muted">
                      Supplier: {draft.attributes.find((a) => a.name === 'Supplier category').value}
                      . Editable in Attributes.
                    </span>
                  )}
                </Field>
                <Field
                  label="Package"
                  help="The physical body and pin arrangement. A package family alone does not guarantee a matching footprint."
                >
                  <input
                    value={draft.package}
                    onChange={(e) => patch({ package: e.target.value })}
                    placeholder="e.g. LQFP-48, SOIC-8, 0603"
                  />
                </Field>
                <Field label="Supplier">
                  <select
                    value={draft.supplier}
                    onChange={(e) => patch({ supplier: e.target.value })}
                  >
                    {['', 'LCSC', 'Mouser', 'DigiKey', 'Other'].map((s) => (
                      <option key={s} value={s}>
                        {s || 'Not specified'}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Supplier part number">
                  <input
                    value={draft.supplierPart}
                    onChange={(e) => patch({ supplierPart: e.target.value })}
                    placeholder="e.g. C8734"
                  />
                </Field>
                <Field label="Description" className="span-2">
                  <textarea
                    rows={2}
                    value={draft.description}
                    onChange={(e) => patch({ description: e.target.value })}
                  />
                </Field>
                {PROVIDERS.includes(draft.supplier) && (
                  <Field
                    label="Supplier product URL"
                    className="span-2"
                    help="LCSC can use its C-number directly. Mouser and DigiKey need a product page link; other providers' links remain in Files & CAD."
                  >
                    <input
                      type="url"
                      value={productLink?.url || ''}
                      placeholder={`https://www.${draft.supplier.toLowerCase()}.com/…`}
                      onChange={(e) => {
                        const links = draft.links.filter((l) => l.id !== productLink?.id);
                        if (e.target.value)
                          links.push({
                            id: productLink?.id || crypto.randomUUID(),
                            kind: 'Product',
                            label: draft.supplier,
                            url: e.target.value,
                          });
                        patch({ links });
                      }}
                    />
                  </Field>
                )}
                <Field label="Tags (comma separated)" className="span-2">
                  <input
                    value={draft.tags.join(', ')}
                    onChange={(e) =>
                      patch({ tags: e.target.value.split(',').map((t) => t.trimStart()) })
                    }
                    placeholder="power, USB, project-name"
                  />
                </Field>
              </div>
            </>
          )}
          {tab === 'Stock' && (
            <>
              <div className="section-intro">
                <h3>Count it. Or keep it approximate.</h3>
                <p>You don’t have to count every part on a reel to know what’s on your bench.</p>
              </div>
              <div className="segmented stock-mode">
                <button
                  type="button"
                  className={draft.stock.mode === 'exact' ? 'active' : ''}
                  onClick={() => patchStock({ mode: 'exact' })}
                >
                  Exact quantity
                </button>
                <button
                  type="button"
                  className={draft.stock.mode === 'level' ? 'active' : ''}
                  onClick={() => patchStock({ mode: 'level' })}
                >
                  Approximate level
                </button>
              </div>
              {draft.stock.mode === 'exact' ? (
                <div className="form-grid">
                  <Field label="Quantity you own">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={draft.stock.count}
                      onChange={(e) =>
                        patchStock({ count: e.target.value === '' ? '' : Number(e.target.value) })
                      }
                    />
                  </Field>
                  <Field label="Show low-stock warning at or below">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={draft.stock.lowAt}
                      onChange={(e) =>
                        patchStock({ lowAt: e.target.value === '' ? '' : Number(e.target.value) })
                      }
                    />
                  </Field>
                </div>
              ) : (
                <div className="level-options">
                  {LEVELS.map((level, i) => (
                    <button
                      type="button"
                      key={level}
                      className={level === draft.stock.level ? 'selected' : ''}
                      onClick={() => patchStock({ level })}
                    >
                      <span className="level-bars">
                        {Array.from({ length: 5 }, (_, n) => (
                          <i key={n} className={n < Math.max(0, i - 1) ? 'filled' : ''} />
                        ))}
                      </span>
                      {level}
                      {level === draft.stock.level && <Check size={17} />}
                    </button>
                  ))}
                </div>
              )}
              <Notice>
                “Empty”, “A few”, and “Low” appear under Needs restock unless their warning is
                accepted or paused. Approximate levels are never added to exact totals.
              </Notice>
              <WarningControls
                key={stockWarning(draft)?.signature || 'none'}
                warning={stockWarning(draft)}
                resolutions={draft.warningResolutions}
                today={today}
                onResolve={(action) => {
                  const warning = stockWarning(draft);
                  patch({
                    warningResolutions: {
                      ...draft.warningResolutions,
                      stock: resolveWarning(warning, action, today),
                    },
                  });
                }}
              />
              {stockWarning(draft) && (
                <p className="small muted top-space">
                  Save the component to apply warning preferences. An expected date pauses the
                  reminder; it does not add stock.
                </p>
              )}
              <CountControls component={draft} onChange={patch} today={today} />
            </>
          )}
          {tab === 'Supplier' && (
            <>
              <div className="supplier-controls">
                <Field label="Supplier data provider">
                  <select value={dataProvider} onChange={(e) => setDataProvider(e.target.value)}>
                    {PROVIDERS.map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                </Field>
                <button
                  type="button"
                  className="button secondary"
                  disabled={!initial.revision || supplierRefresh?.running}
                  onClick={() => supplierRefresh.refresh([initial.id], dataProvider)}
                >
                  <RefreshCw size={16} />
                  Refresh supplier data
                </button>
              </div>
              <p className="small muted top-space">
                Refresh uses saved part numbers and links. Save any changes before refreshing.
                Supplier stock is separate from your owned stock.
              </p>
              <section className="supplier-detail">
                <SupplierData
                  data={supplierData}
                  imagePending={pending.some(
                    (file) => file.id === supplierData?.image?.attachmentId,
                  )}
                  resolutions={latest?.warningResolutions || draft.warningResolutions}
                  today={today}
                  onResolve={
                    initial.revision
                      ? (action, signature) =>
                          onSupplierWarningResolve(initial.id, dataProvider, action, signature)
                      : undefined
                  }
                />
              </section>
              {supplierData?.product && (
                <>
                  <h3>Latest fetched details</h3>
                  <dl className="supplier-specs">
                    {['name', 'mpn', 'manufacturer', 'category', 'package', 'description'].map(
                      (field) => (
                        <div key={field}>
                          <dt>{field === 'mpn' ? 'MPN' : field}</dt>
                          <dd>{supplierData.product[field] || 'Not reported'}</dd>
                        </div>
                      ),
                    )}
                  </dl>
                  <p className="small muted top-space">
                    Use these details to replace the listed descriptive fields and matching
                    attributes, and add fetched links. You can edit them before saving.
                  </p>
                  <button
                    type="button"
                    className="button secondary top-space"
                    disabled={!!supplierData.error}
                    onClick={() => {
                      const p = supplierData.product,
                        attrs = new Map(draft.attributes.map((a) => [a.name.toLowerCase(), a]));
                      p.attributes?.forEach((a) => attrs.set(a.name.toLowerCase(), a));
                      patch({
                        ...Object.fromEntries(
                          ['name', 'manufacturer', 'package', 'description']
                            .filter((k) => p[k])
                            .map((k) => [k, p[k]]),
                        ),
                        ...(p.category && p.category !== 'Other'
                          ? {
                              category: p.category,
                              categoryOrigin: supplierCategoryOrigin(p.category, dataProvider),
                            }
                          : {}),
                        attributes: [...attrs.values()],
                        links: [
                          ...draft.links,
                          ...(p.links || []).filter(
                            (l) => !draft.links.some((current) => current.url === l.url),
                          ),
                        ],
                      });
                      setNotice(
                        'Fetched details applied to this draft. Review and save your changes.',
                      );
                    }}
                  >
                    Use fetched details in this draft
                  </button>
                </>
              )}
            </>
          )}
          {tab === 'Attributes' && (
            <>
              <div className="section-intro">
                <h3>The details that make a part fit.</h3>
                <p>
                  Add electrical ratings and plain-language notes. Use the info icon to read what
                  each rating means.
                </p>
              </div>
              <div className="attribute-head">
                <span>Attribute</span>
                <span>Value / rating</span>
              </div>
              {draft.attributes.map((a, i) => (
                <div className="attribute-editor" key={i}>
                  <div className="attribute-row">
                    <input
                      aria-label={`Attribute ${i + 1} name`}
                      list="attribute-names"
                      value={a.name}
                      onChange={(e) =>
                        updateAttribute(i, {
                          name: e.target.value,
                          help: ATTRIBUTE_HELP[e.target.value] || a.help,
                        })
                      }
                      placeholder="e.g. Clamping voltage"
                    />
                    <input
                      aria-label={`Attribute ${i + 1} value`}
                      value={a.value}
                      onChange={(e) => updateAttribute(i, { value: e.target.value })}
                      placeholder="e.g. 9.2 V at 1 A"
                    />
                    {a.help && (
                      <span className="help" tabIndex={0} aria-label={a.help}>
                        <Info size={17} />
                        <span className="tooltip">{a.help}</span>
                      </span>
                    )}
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Remove attribute ${i + 1}`}
                      onClick={() =>
                        patch({ attributes: draft.attributes.filter((_, j) => i !== j) })
                      }
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <input
                    className="attribute-help-input"
                    aria-label={`Attribute ${i + 1} explanation`}
                    value={a.help || ''}
                    onChange={(e) => updateAttribute(i, { help: e.target.value })}
                    placeholder="Optional explanation: what should a beginner look for?"
                  />
                </div>
              ))}
              <datalist id="attribute-names">
                {Object.keys(ATTRIBUTE_HELP).map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
              <button
                type="button"
                className="button secondary"
                onClick={() =>
                  patch({ attributes: [...draft.attributes, { name: '', value: '', help: '' }] })
                }
              >
                <Plus size={16} />
                Add attribute
              </button>
              <div className="save-preset">
                <h4>Reuse this setup</h4>
                <p className="muted small">
                  Save the category, package, KiCad names, and attributes as a preset.
                </p>
                <div className="inline-form">
                  <input
                    aria-label="Preset name"
                    placeholder="Preset name"
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                  />
                  <button
                    type="button"
                    className="button secondary"
                    disabled={!presetName.trim()}
                    onClick={async () => {
                      try {
                        await onPreset({
                          id:
                            presets.find((p) => p.name === presetName.trim())?.id ||
                            crypto.randomUUID(),
                          kind: 'preset',
                          name: presetName.trim(),
                          category: draft.category,
                          package: draft.package,
                          attributes: draft.attributes,
                          kicad: draft.kicad,
                        });
                        setNotice('Preset saved to this inventory.');
                      } catch (e) {
                        setError(e.message);
                      }
                    }}
                  >
                    <BookmarkPlus size={16} />
                    Save preset
                  </button>
                </div>
              </div>
            </>
          )}
          {tab === 'Files & CAD' && (
            <>
              <div ref={galleryRef} className="editor-media">
                <MediaGallery
                  files={[...existingAttachments, ...pending]}
                  activeId={previewId}
                  onSelect={setPreviewId}
                  preferredSymbol={draft.kicad?.symbol}
                  component={draft}
                />
              </div>
              <div className="section-title">
                <div>
                  <h3>Files that travel with the part</h3>
                  <p className="muted small">
                    Embedded files stay inside your inventory. Up to 20 MB each.
                  </p>
                </div>
              </div>
              <div className="attachment-upload">
                <select
                  aria-label="Attachment type"
                  value={attachmentKind}
                  onChange={(e) => setAttachmentKind(e.target.value)}
                >
                  {ATTACHMENT_KINDS.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
                <label className="button secondary">
                  <Upload size={16} />
                  Attach local files
                  <input
                    type="file"
                    multiple
                    className="sr-only"
                    disabled={busy}
                    onChange={addFiles}
                  />
                </label>
              </div>
              <div className="attachment-list">
                {[...existingAttachments, ...pending].map((a) => (
                  <div className="attachment" key={a.id}>
                    {a.kind === 'Image' ? (
                      <ImagePreview file={a} />
                    ) : (
                      <ResourceIcon resource={a} size={20} />
                    )}
                    <div>
                      <strong>{a.name}</strong>
                      <small>
                        {a.kind} · {(a.data.length / 1024).toFixed(0)} KB
                        {pending.some((p) => p.id === a.id) ? ' · Pending save' : ' · Embedded'}
                      </small>
                      {['Footprint', '3D model'].includes(a.kind) && (
                        <div className="attachment-match">
                          <CadMatchBadge match={cadMatchFor(draft, a.id)} />
                          <select
                            aria-label={`Match quality for ${a.name}`}
                            value={
                              cadMatchFor(draft, a.id).quality === 'exact' &&
                              !cadMatchFor(draft, a.id).verified
                                ? 'library-exact'
                                : cadMatchFor(draft, a.id).quality
                            }
                            onChange={(e) => reviewMatch(a, e.target.value)}
                          >
                            <option value="unverified">Unverified</option>
                            {cadMatchFor(draft, a.id).quality === 'exact' &&
                              !cadMatchFor(draft, a.id).verified && (
                                <option value="library-exact" disabled>
                                  1:1 library match
                                </option>
                              )}
                            <option value="nearest">Nearest match</option>
                            <option value="exact">1:1 — checked against datasheet</option>
                          </select>
                          {draft.kicad?.matches?.[a.id]?.sourceUrl && (
                            <External url={draft.kicad.matches[a.id].sourceUrl}>
                              KiCad source
                            </External>
                          )}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Preview ${a.name}`}
                      onClick={() => {
                        setPreviewId(a.id);
                        galleryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                    >
                      <Eye size={17} />
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Download ${a.name}`}
                      onClick={() => download(a.data, a.name, a.mime)}
                    >
                      <Download size={17} />
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Remove ${a.name}`}
                      onClick={() => {
                        setRemovedImages((ids) => [...ids, a.id]);
                        setPending((p) => p.filter((x) => x.id !== a.id));
                        patch({ attachmentIds: draft.attachmentIds.filter((id) => id !== a.id) });
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
              </div>
              <div className="section-title top-space">
                <h3>Web links & downloadable resources</h3>
                <button
                  type="button"
                  className="text-button"
                  onClick={() =>
                    patch({
                      links: [
                        ...draft.links,
                        { id: crypto.randomUUID(), kind: 'Reference', label: '', url: '' },
                      ],
                    })
                  }
                >
                  <Plus size={16} />
                  Add link
                </button>
              </div>
              {draft.links.map((l, i) => (
                <div className="link-editor" key={l.id}>
                  <div className="inline-form">
                    <ResourceIcon resource={l} />
                    <select
                      aria-label={`Link ${i + 1} type`}
                      value={l.kind}
                      onChange={(e) => updateLink(i, { kind: e.target.value })}
                    >
                      {[
                        'Product',
                        'Datasheet',
                        'Image',
                        'Footprint',
                        'Symbol',
                        '3D model',
                        'Schematic',
                        'CAD resources',
                        'Reference',
                      ].map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                    <input
                      aria-label={`Link ${i + 1} label`}
                      placeholder="Label"
                      value={l.label}
                      onChange={(e) => updateLink(i, { label: e.target.value })}
                    />
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Remove link ${i + 1}`}
                      onClick={() => patch({ links: draft.links.filter((_, j) => i !== j) })}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <input
                    aria-label={`Link ${i + 1} URL`}
                    placeholder="https://…"
                    value={l.url}
                    onChange={(e) => updateLink(i, { url: e.target.value })}
                  />
                  {safeUrl(l.url) && (
                    <div className="link-actions">
                      <External url={l.url}>Open link</External>
                      {!['Product', 'Reference', 'CAD resources'].includes(l.kind) && (
                        <button
                          type="button"
                          className="text-button"
                          disabled={busy}
                          onClick={() => embed(l.url, l.kind)}
                        >
                          Download into vault
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
              <div className="kicad-section">
                <Suspense fallback={<Busy>Loading KiCad library index…</Busy>}>
                  <KicadMatcher
                    component={draft}
                    busy={busy}
                    setBusy={setBusy}
                    onAdd={(result) => {
                      const existing = new Set([
                        ...draft.attachmentIds,
                        ...pending.map((f) => f.id),
                      ]);
                      setPending((p) => [...p, ...result.files.filter((f) => !existing.has(f.id))]);
                      setRemovedImages((ids) =>
                        ids.filter((id) => !result.files.some((f) => f.id === id)),
                      );
                      setDraft((d) => ({
                        ...d,
                        kicad: {
                          ...d.kicad,
                          footprint: result.footprint,
                          symbol: result.symbol || d.kicad?.symbol || '',
                          matches: mergeCadMatches(d, result.matches),
                        },
                      }));
                    }}
                  />
                </Suspense>
                <div className="eyebrow">KICAD LIBRARY REFERENCES</div>
                <div className="form-grid">
                  <Field
                    label="Symbol"
                    help="Use KiCad’s Library:Symbol naming, such as Device:R. Symbol and footprint pin numbers must match your actual part."
                  >
                    <input
                      value={draft.kicad?.symbol || ''}
                      onChange={(e) =>
                        patch({
                          kicad: { ...draft.kicad, symbol: e.target.value, status: 'Not checked' },
                        })
                      }
                      placeholder="Device:R"
                    />
                  </Field>
                  <Field label="Footprint">
                    <input
                      disabled={busy}
                      value={draft.kicad?.footprint || ''}
                      onChange={(e) =>
                        patch({
                          kicad: {
                            ...draft.kicad,
                            footprint: e.target.value,
                            status: 'Not checked',
                          },
                        })
                      }
                      placeholder="Resistor_SMD:R_0603_1608Metric"
                    />
                  </Field>
                  <Field label="Compatibility note" className="span-2">
                    <input
                      value={draft.kicad?.status || ''}
                      onChange={(e) => patch({ kicad: { ...draft.kicad, status: e.target.value } })}
                      placeholder="Checked against the datasheet…"
                    />
                  </Field>
                </div>
                <p className="small muted">
                  Fetch a symbol by its library name below. Use the matching tool above to fetch a
                  footprint and its referenced 3D models together. A download alone does not verify
                  compatibility.
                </p>
                <div className="button-row">
                  {resources
                    .filter((r) => r.kind === 'Symbol')
                    .map((r) => (
                      <button
                        type="button"
                        key={r.kind}
                        className="button secondary small-button"
                        disabled={busy}
                        onClick={() => embed(r.url, r.kind, r.name, r.symbol)}
                      >
                        <Download size={14} />
                        Fetch {r.kind.toLowerCase()}
                      </button>
                    ))}
                </div>
                <External url="https://www.kicad.org/libraries/download/">
                  Browse official libraries
                </External>
              </div>
            </>
          )}
          {tab === 'Notes' && (
            <Field label="Notes, project ideas, and things to remember">
              <textarea
                className="notes-area"
                rows={13}
                value={draft.notes}
                onChange={(e) => patch({ notes: e.target.value })}
                placeholder="Pinout reminders, substitutes, circuit ideas, test results…"
              />
            </Field>
          )}
          <Notice>{notice}</Notice>
          <Notice error>{error}</Notice>
        </div>
        <footer className="modal-footer">
          {initial.revision && (
            <button
              type="button"
              className="button danger subtle"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    `Delete ${initial.name}? Deletion is kept for syncing to other copies.`,
                  )
                )
                  onDelete(initial);
              }}
            >
              <Trash2 size={16} />
              Delete
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="button secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={busy}>
            {busy ? (
              <Busy />
            ) : (
              <>
                <Check size={17} />
                Save component
              </>
            )}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
