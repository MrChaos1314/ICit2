import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Plus,
  Upload,
  Download,
  LockKeyhole,
  LockKeyholeOpen,
  LayoutGrid,
  Package,
  SlidersHorizontal,
  ChevronDown,
  Cpu,
  CircuitBoard,
  FolderOpen,
  ArrowUpDown,
  X,
  Menu,
  Check,
  AlertTriangle,
  Layers3,
  HardDrive,
  BookmarkPlus,
  Trash2,
  Minus,
  ExternalLink,
  ClipboardList,
  RefreshCw,
  ArrowLeftRight,
} from 'lucide-react';
import Gate from './components/Gate';
import ThemeToggle from './components/ThemeToggle';
import { useTheme } from './lib/useTheme';
import {
  readDevicePreferences,
  cacheDevicePreferences,
  inventoryPreferences,
  updatePreferences,
} from './lib/preferences';
import Editor from './components/Editor';
import ImportDialog from './components/ImportDialog';
import TransferDialog from './components/TransferDialog';
import BomDialog from './components/BomDialog';
import CompareDialog from './components/CompareDialog';
import { applyBomBuild } from './lib/bom';
import { useSupplierRefresh } from './lib/useSupplierRefresh';
import { cachedSupplier } from './lib/supplier-refresh';
import SupplierDialog from './components/SupplierDialog';
import SupplierData from './components/SupplierData';
import { needsRestock, stockWarning, supplierWarning, resolveWarning } from './lib/warnings';
import { useToday } from './lib/useToday';
import WarningControls from './components/WarningControls';
import { preserveRefreshedCategory } from './lib/categories';
import {
  imageFirst,
  preserveRefreshedImages,
  reconcileImageReferences,
} from './lib/supplier-images';
import { Brand, Modal, Notice, External } from './components/common';
import { CATEGORIES, BUILTIN_PRESETS, newComponent, isLow, stockLabel } from './lib/model';
import { createSession, unseal } from './lib/crypto';
import { encodeInventory, PLAIN_SESSION } from './lib/inventory-file';
import { cacheSet, cacheClear, download } from './lib/storage';
import { searchComponents } from './lib/search';
import { checkCount, countStatus } from './lib/counting';
import { applyReviewedMerge } from './lib/inventory-merge';
import { importPurchase } from './lib/import-task';
import { removeImportHistory } from './lib/import-history';
import { applyDuplicateMerge } from './lib/duplicates';
import CountDialog from './components/CountDialog';
import DuplicateDialog from './components/DuplicateDialog';
import MediaGallery from './components/MediaGallery';
import ResourceSummary from './components/ResourceSummary';
import ResourceIcon from './components/ResourceIcon';
import SidebarGroup from './components/SidebarGroup';
import LibraryRefreshDialog from './components/LibraryRefreshDialog';
import { useLibraryRefresh } from './lib/useLibraryRefresh';
import BulkStockDialog from './components/BulkStockDialog';
import { markOutOfStock } from './lib/bulk-stock';
import CadMatchBadge from './components/CadMatchBadge';
import { cadMatchFor } from './lib/kicad-matching';
import ComponentValue from './components/ComponentValue';

function Thumbnail({ component, db }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    const file = component.attachmentIds
      .map((id) => db.attachment(id))
      .filter(Boolean)
      .sort(imageFirst)
      .find((a) => a?.kind === 'Image' && /^image\/(png|jpeg|webp|gif|avif)$/.test(a.mime));
    if (file) {
      const url = URL.createObjectURL(new Blob([file.data], { type: file.mime }));
      setSrc(url);
      return () => URL.revokeObjectURL(url);
    }
    setSrc('');
  }, [component.revision, db]);
  return (
    <div className={`part-thumb ${component.category === 'Microcontrollers' ? 'mcu' : ''}`}>
      {src ? (
        <img src={src} alt={`Product image for ${component.name}`} />
      ) : component.category === 'Microcontrollers' ? (
        <Cpu size={25} />
      ) : (
        <CircuitBoard size={24} />
      )}
    </div>
  );
}

export default function App() {
  const today = useToday();
  const [vault, setVault] = useState(null),
    [version, setVersion] = useState(0),
    [modal, setModal] = useState(null),
    [editing, setEditing] = useState(null),
    [editingFiles, setEditingFiles] = useState([]),
    [mediaId, setMediaId] = useState(null),
    [editorTab, setEditorTab] = useState('Details');
  const [query, setQuery] = useState(''),
    [category, setCategory] = useState('All components'),
    [scope, setScope] = useState('inventory'),
    [stockFilter, setStockFilter] = useState('all'),
    [sort, setSort] = useState('recent');
  const [selectedIds, setSelectedIds] = useState(() => new Set()),
    [bulkSelection, setBulkSelection] = useState([]);
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [saving, setSaving] = useState(false),
    [fileProblem, setFileProblem] = useState(false),
    [mobileNav, setMobileNav] = useState(false),
    [limit, setLimit] = useState(100);
  const [preferences, setPreferences] = useState(readDevicePreferences);
  const autoLock = preferences.autoLock;
  const { theme, toggleTheme } = useTheme(vault ? preferences.theme : undefined, (next) =>
    changePreferences({ theme: next }),
  );
  const active = useRef(null),
    queue = useRef(Promise.resolve()),
    dirty = useRef(false),
    pending = useRef(0),
    searchRef = useRef(null),
    locking = useRef(false);
  const open = (value) => {
    active.current = value;
    setVault(value);
    restorePreferences(value.db);
    setQuery('');
    setCategory('All components');
    setScope('inventory');
    setError('');
    setNotice(
      value.recoveryBackup
        ? `A different local recovery copy was preserved at ${value.recoveryBackup}. Use Merge a copy if it contains changes you need.`
        : '',
    );
    setFileProblem(false);
    setSelectedIds(new Set());
    setBulkSelection([]);
    dirty.current = false;
    locking.current = false;
    if (value.preferencesAdded && value.path) persist().catch(() => {});
  };
  const queueSave = (write) => {
    const target = active.current;
    pending.current++;
    setSaving(true);
    const task = queue.current
      .catch(() => {})
      .then(() => write(target))
      .finally(() => {
        pending.current--;
        if (!pending.current) setSaving(false);
      });
    queue.current = task;
    return task;
  };
  const saveRecovery = (target, bytes) =>
    cacheSet({
      bytes,
      inventoryId: target.db.id,
      name: target.name,
      savedAt: new Date().toISOString(),
    });
  const persist = () => {
    dirty.current = true;
    return queueSave(async (target) => {
      const bytes = await encodeInventory(target.db, target.session);
      await saveRecovery(target, bytes);
      target.bytes = bytes;
      dirty.current = false;
      if (target.path && window.icitDesktop) {
        try {
          await window.icitDesktop.saveVault(bytes);
          setFileProblem(false);
        } catch (e) {
          setFileProblem(true);
          setError(`Saved in local recovery. The shared file was not updated. ${e.message}`);
        }
      }
    }).catch((e) => {
      dirty.current = true;
      setError(e.message);
      throw e;
    });
  };
  const changeProtection = ({ remove, username, password }) =>
    queueSave(async (target) => {
      let session;
      if (remove) {
        // Reauthenticate against the latest protected snapshot, including after a rekey.
        const verified = await unseal(target.bytes, username, password);
        verified.bytes.fill(0);
        session = PLAIN_SESSION;
      } else session = await createSession(username, password);
      const bytes = await encodeInventory(target.db, session);
      // A changed/missing bound file must leave the session and recovery in the old mode.
      if (target.path) {
        const result = await window.icitDesktop.saveVault(
          bytes,
          'save',
          target.session === PLAIN_SESSION,
        );
        if (!result) throw new Error('Protection change canceled.');
      }
      let warning = '';
      try {
        await saveRecovery(target, bytes);
      } catch (e) {
        if (!target.path) throw e;
        // The file is already committed. Never autosave with the old session.
        try {
          await cacheClear();
          warning = 'File updated. Local recovery is unavailable until your next successful save.';
        } catch {
          warning =
            'File updated, but local recovery still uses the previous protection. Save again to update it.';
        }
      }
      Object.assign(target, { session, bytes });
      setVault({ ...target });
      dirty.current = Boolean(warning);
      setFileProblem(false);
      setError(warning);
      setNotice('');
      return warning;
    });
  const changed = async () => {
    setVersion((v) => v + 1);
    await persist();
  };
  const restorePreferences = (db) => {
    const values = inventoryPreferences(db);
    setPreferences(values);
    cacheDevicePreferences(values);
  };
  const changePreferences = (patch) => {
    if (!active.current || locking.current) return;
    try {
      const values = updatePreferences(active.current.db, patch);
      setPreferences(values);
      cacheDevicePreferences(values);
      changed().catch(() => {});
    } catch (e) {
      setError(e.message);
    }
  };
  const supplierRefresh = useSupplierRefresh(
    vault,
    active,
    changed,
    preferences.supplierRefresh,
    (patch) => changePreferences({ supplierRefresh: patch }),
  );
  const libraryRefresh = useLibraryRefresh(vault, active, changed);
  const onSupplierWarningResolve = async (id, provider, action, signature) => {
    const current = active.current?.db.records('component').find((c) => c.id === id);
    const warning = current && supplierWarning(cachedSupplier(current, provider));
    if (!warning || warning.signature !== signature)
      throw new Error('The supplier result changed. Review the current warning and try again.');
    const resolution = resolveWarning(warning, action, today);
    active.current.db.put({
      ...current,
      warningResolutions: { ...current.warningResolutions, [warning.key]: resolution },
    });
    await changed();
  };
  const closeModal = useCallback(() => {
    setEditingFiles([]);
    setModal(null);
    setEditing(null);
  }, []);
  const saveFile = (mode = 'save') =>
    queueSave(async (target) => {
      // Export is still possible while recovery storage is unavailable.
      if (dirty.current) target.bytes = await encodeInventory(target.db, target.session);
      const kind = target.session === PLAIN_SESSION ? 'Unencrypted' : 'Encrypted';
      let result;
      if (window.icitDesktop) {
        result = await window.icitDesktop.saveVault(target.bytes, mode);
        if (!result) throw new Error('Save canceled. The selected file was not updated.');
        if (result.copy) {
          setNotice(`${kind} copy exported to ${result.path}. Working file: ${target.path}`);
          return result;
        }
        Object.assign(target, result);
        setFileProblem(false);
        setVault({ ...target });
      } else {
        download(target.bytes, target.name.endsWith('.icit') ? target.name : `${target.name}.icit`);
      }
      if (dirty.current || result) {
        try {
          await saveRecovery(target, target.bytes);
          dirty.current = false;
          setError('');
        } catch (error) {
          dirty.current = true;
          setError(`Local recovery is out of date. Save again before closing. ${error.message}`);
        }
      }
      setNotice(
        result
          ? `${kind} inventory saved.`
          : `${kind} inventory downloaded. Replace the shared copy with this file to sync.`,
      );
      return result;
    });
  const lock = async (options = {}) => {
    if (locking.current || !active.current) return;
    locking.current = true;
    supplierRefresh.cancel();
    libraryRefresh.cancel();
    try {
      await queue.current.catch(() => {});
      if (dirty.current) await persist();
      if (options.incoming)
        await cacheSet({ ...options.incoming, savedAt: new Date().toISOString() });
      active.current.db.close();
      active.current.release?.();
      active.current = null;
      await window.icitDesktop?.detach();
      setVault(null);
      setEditingFiles([]);
      setModal(null);
      setEditing(null);
      setSelectedIds(new Set());
      setBulkSelection([]);
      setError('');
      setNotice('');
    } catch (e) {
      setError(`Could not close safely: ${e.message}`);
    } finally {
      locking.current = false;
    }
  };
  useEffect(() => {
    const handler = (e) => {
      if (dirty.current || pending.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);
  useEffect(() => {
    if (!vault || !autoLock) return;
    let timer;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => lock(), autoLock * 60000);
    };
    reset();
    window.addEventListener('pointerdown', reset);
    window.addEventListener('keydown', reset);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', reset);
      window.removeEventListener('keydown', reset);
    };
  }, [vault, autoLock]);
  useEffect(() => {
    const handler = (e) => {
      if (!vault) return;
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        if (locking.current || pending.current || modal === 'transfer') return;
        saveFile().catch((e) => setError(e.message));
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [vault, modal]);
  useEffect(() => {
    setLimit(100);
    setSelectedIds(new Set());
  }, [query, category, scope, stockFilter]);
  const components = useMemo(() => vault?.db.records('component') || [], [vault, version]);
  const importHistory = useMemo(
    () => (modal === 'import' ? vault?.db.records('import') : []),
    [modal, vault, version],
  );
  const presets = useMemo(() => vault?.db.records('preset') || [], [vault, version]);
  const filtered = useMemo(() => {
    let list = searchComponents(components, query).filter(
      (c) =>
        (category === 'All components' || c.category === category) &&
        (scope !== 'low' || needsRestock(c, today)) &&
        (stockFilter === 'all' || c.stock.mode === stockFilter),
    );
    if (!query)
      list = [...list].sort((a, b) =>
        sort === 'name' ? a.name.localeCompare(b.name) : b.updatedAt.localeCompare(a.updatedAt),
      );
    return list;
  }, [components, query, category, scope, stockFilter, sort, today]);
  const selectedComponents = filtered.filter((c) => selectedIds.has(c.id));
  const assets = useMemo(() => {
    if (!vault || scope !== 'files') return [];
    const rows = [];
    for (const c of filtered) {
      c.attachmentIds.forEach((id) => {
        const a = vault.db.attachment(id);
        if (a) rows.push({ ...a, component: c });
      });
      c.links.forEach((l) => rows.push({ ...l, name: l.label || l.kind, component: c }));
    }
    return rows;
  }, [vault, filtered, scope, version]);
  if (!vault) return <Gate onOpen={open} theme={theme} onToggleTheme={toggleTheme} />;
  const plain = vault.session === PLAIN_SESSION;
  const ProtectionIcon = plain ? LockKeyholeOpen : LockKeyhole;
  const protection = plain ? 'Unencrypted' : 'Encrypted';
  const exact = components.filter((c) => c.stock.mode === 'exact'),
    approximate = components.length - exact.length,
    low = components.filter((c) => needsRestock(c, today)).length;
  const navigate = (newScope, newCategory = 'All components') => {
    setScope(newScope);
    setCategory(newCategory);
    setMobileNav(false);
  };
  const edit = (c, tab = 'Details') => {
    setEditorTab(tab);
    setEditingFiles([]);
    setEditing(c);
    setModal('editor');
    setNotice('');
  };
  const viewMedia = (component, id) => {
    setEditing(component);
    setMediaId(id);
    setModal('media');
  };
  const openLibraryRefresh = (kind) => {
    libraryRefresh.reset();
    setModal(`refresh-${kind}`);
  };
  const adjust = async (c, delta) => {
    try {
      vault.db.put({ ...c, stock: { ...c.stock, count: Math.max(0, c.stock.count + delta) } });
      await changed();
    } catch (e) {
      setError(e.message);
    }
  };
  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNav ? 'open' : ''}`}>
        <div className="sidebar-top">
          <Brand />
          <button
            className="icon-button mobile-only"
            aria-label="Close menu"
            onClick={() => setMobileNav(false)}
          >
            <X />
          </button>
        </div>
        <SidebarGroup
          id="workbench"
          title="My workbench"
          badge="LOCAL"
          collapsed={preferences.sidebar.workbench}
          onToggle={() =>
            changePreferences({ sidebar: { workbench: !preferences.sidebar.workbench } })
          }
        >
          <nav className="main-nav" aria-label="Main navigation">
            <button
              className={scope === 'inventory' && category === 'All components' ? 'active' : ''}
              onClick={() => navigate('inventory')}
            >
              <LayoutGrid size={18} />
              All components<span>{components.length}</span>
            </button>
            <button className={scope === 'low' ? 'active' : ''} onClick={() => navigate('low')}>
              <AlertTriangle size={18} />
              Needs restock{low > 0 && <span className="nav-warning">{low}</span>}
            </button>
            <button className={scope === 'files' ? 'active' : ''} onClick={() => navigate('files')}>
              <FolderOpen size={18} />
              Files & links
            </button>
          </nav>
        </SidebarGroup>
        <SidebarGroup
          id="categories"
          title="Categories"
          collapsed={preferences.sidebar.categories}
          onToggle={() =>
            changePreferences({ sidebar: { categories: !preferences.sidebar.categories } })
          }
        >
          <nav className="category-nav" aria-label="Component categories">
            {CATEGORIES.map((c, i) => (
              <button
                key={c}
                className={category === c ? 'active' : ''}
                onClick={() => navigate('inventory', c)}
              >
                <span className={`category-dot color-${i % 5}`} />
                {c}
                <span>{components.filter((x) => x.category === c).length || ''}</span>
              </button>
            ))}
          </nav>
        </SidebarGroup>
        <SidebarGroup
          id="tools"
          title="Library tools"
          collapsed={preferences.sidebar.tools}
          onToggle={() => changePreferences({ sidebar: { tools: !preferences.sidebar.tools } })}
        >
          <nav className="main-nav">
            <button
              onClick={() => {
                setMobileNav(false);
                setModal('count');
              }}
            >
              <Check size={18} />
              Check physical stock
            </button>
            <button
              onClick={() => {
                setMobileNav(false);
                setModal('duplicates');
              }}
            >
              <Layers3 size={18} />
              Duplicate cleanup
            </button>
            <button
              onClick={() => {
                setMobileNav(false);
                setModal('bom');
              }}
            >
              <ClipboardList size={18} />
              Project BOMs
            </button>
            <button
              onClick={() => {
                setMobileNav(false);
                setModal('compare');
              }}
            >
              <ArrowLeftRight size={18} />
              Compare inventories
            </button>
            <button onClick={() => setModal('presets')}>
              <BookmarkPlus size={18} />
              Presets
            </button>
            <button onClick={() => setModal('import')}>
              <Upload size={18} />
              Import components
            </button>
            <button onClick={() => setModal('transfer')}>
              <Download size={18} />
              Sync & export
            </button>
          </nav>
        </SidebarGroup>
        <div className="sidebar-bottom">
          <button
            className="vault-indicator"
            onClick={() => lock()}
            aria-label={`${plain ? 'Close' : 'Lock'} storage ${vault.name}`}
            title={`${plain ? 'Close' : 'Lock'} ${vault.name}`}
          >
            <span>
              <ProtectionIcon size={17} />
            </span>
            <div>
              <strong>{vault.name}</strong>
              <span className="vault-lock-label">{plain ? 'Close' : 'Lock'} storage</span>
              <small>
                {saving
                  ? 'Saving changes…'
                  : dirty.current
                    ? 'Save needs attention'
                    : fileProblem
                      ? 'File not updated · recovery saved'
                      : vault.path
                        ? `${protection} · saved to file`
                        : `${protection} · local recovery`}
              </small>
            </div>
          </button>
        </div>
      </aside>
      {mobileNav && <div className="sidebar-scrim" onClick={() => setMobileNav(false)} />}
      <div className="main-area">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-only"
              aria-label="Open menu"
              onClick={() => setMobileNav(true)}
            >
              <Menu />
            </button>
            <span>Workbench</span>
            <span className="slash">/</span>
            <strong>
              {scope === 'files'
                ? 'Files & links'
                : scope === 'low'
                  ? 'Needs restock'
                  : 'Component library'}
            </strong>
          </div>
          <div className="topbar-actions">
            {plain ? (
              <span className="badge warning">Unencrypted</span>
            ) : (
              <span className="local-pill">
                <HardDrive size={14} />
                Local storage
              </span>
            )}
            <ThemeToggle theme={theme} onToggle={toggleTheme} />
            <button
              className="icon-button"
              aria-label={plain ? 'Save unencrypted inventory' : 'Save encrypted inventory'}
              onClick={() => saveFile().catch((e) => setError(e.message))}
            >
              <Download size={18} />
            </button>
            <button
              className="icon-button"
              aria-label={plain ? 'Close inventory' : 'Lock inventory'}
              onClick={() => lock()}
            >
              <ProtectionIcon size={18} />
            </button>
          </div>
        </header>
        <main className="workspace">
          <div className="page-heading">
            <div>
              <div className="eyebrow">YOUR COMPONENT LIBRARY</div>
              <h1>
                {scope === 'files'
                  ? 'Files & links'
                  : scope === 'low'
                    ? 'Needs restock'
                    : category === 'All components'
                      ? 'Everything on your bench.'
                      : category}
              </h1>
              <p>
                {scope === 'files'
                  ? 'Datasheets, footprints, and the references you keep close.'
                  : scope === 'low'
                    ? 'The parts to put on your next order.'
                    : 'Find the right part. Get back to making.'}
              </p>
            </div>
            <div className="button-row">
              <button className="button secondary" onClick={() => setModal('suppliers')}>
                <RefreshCw size={16} className={supplierRefresh.running ? 'spin' : ''} />
                {supplierRefresh.running ? 'Refreshing suppliers…' : 'Supplier updates'}
              </button>
              <button className="button secondary" onClick={() => setModal('import')}>
                <Upload size={16} />
                Import
              </button>
              <button className="button primary" onClick={() => edit(newComponent())}>
                <Plus size={18} />
                Add component
              </button>
            </div>
          </div>
          {error && (
            <div className="global-alert">
              <Notice error>{error}</Notice>
              <button
                aria-label="Dismiss error"
                className="icon-button"
                onClick={() => setError('')}
              >
                <X size={16} />
              </button>
            </div>
          )}
          {notice && (
            <div className="global-alert">
              <Notice>{notice}</Notice>
              <button
                aria-label="Dismiss notification"
                className="icon-button"
                onClick={() => setNotice('')}
              >
                <X size={16} />
              </button>
            </div>
          )}
          <section className="stats-grid" aria-label="Inventory summary">
            <div className="stat-card">
              <span>
                Unique components
                <Layers3 size={18} />
              </span>
              <strong>{components.length.toLocaleString()}</strong>
              <small>Across {new Set(components.map((c) => c.category)).size} categories</small>
            </div>
            <div className="stat-card">
              <span>
                Counted pieces
                <Package size={18} />
              </span>
              <strong>{exact.reduce((n, c) => n + c.stock.count, 0).toLocaleString()}</strong>
              <small>{exact.length} components with an exact count</small>
            </div>
            <div className="stat-card">
              <span>
                Approximate stock
                <SlidersHorizontal size={18} />
              </span>
              <strong>
                {approximate.toLocaleString()}
                <em>parts</em>
              </strong>
              <small>Tracked by level, without counting</small>
            </div>
            <button className="stat-card restock-stat" onClick={() => navigate('low')}>
              <span>
                Needs restock
                <AlertTriangle size={18} />
              </span>
              <strong>
                {low.toLocaleString()}
                <em>parts</em>
              </strong>
              <small>Active low-stock reminders</small>
            </button>
          </section>
          <section className="inventory-panel">
            <div className="inventory-toolbar">
              <div className="search-box">
                <Search size={19} />
                <input
                  ref={searchRef}
                  aria-label="Search components"
                  placeholder="Search parts, ratings, packages, or tags…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {query ? (
                  <button
                    className="icon-button"
                    aria-label="Clear search"
                    onClick={() => setQuery('')}
                  >
                    <X size={16} />
                  </button>
                ) : (
                  <kbd>Ctrl K</kbd>
                )}
              </div>
              <select
                aria-label="Filter stock mode"
                value={stockFilter}
                onChange={(e) => setStockFilter(e.target.value)}
              >
                <option value="all">All stock types</option>
                <option value="exact">Exact counts</option>
                <option value="level">Approximate levels</option>
              </select>
              <select
                aria-label="Sort components"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
              >
                <option value="recent">Recently updated</option>
                <option value="name">Name A–Z</option>
              </select>
              <div className="mobile-library-refresh">
                <button
                  className="button secondary"
                  onClick={() => openLibraryRefresh('categories')}
                >
                  <RefreshCw size={15} />
                  Categories
                </button>
                <button
                  className="button secondary"
                  onClick={() => openLibraryRefresh('resources')}
                >
                  <RefreshCw size={15} />
                  Resources
                </button>
              </div>
            </div>
            {scope !== 'files' && selectedComponents.length > 0 && (
              <div
                className="selection-toolbar"
                role="region"
                aria-label="Selected component actions"
              >
                <div aria-live="polite">
                  <strong>{selectedComponents.length} selected</strong>
                  <small>From the current search and filters</small>
                </div>
                <button
                  className="button secondary"
                  disabled={saving}
                  onClick={() => {
                    setBulkSelection(selectedComponents);
                    setModal('bulk-stock');
                  }}
                >
                  Mark out of stock
                </button>
                <button className="text-button" onClick={() => setSelectedIds(new Set())}>
                  Clear selection
                </button>
              </div>
            )}
            {scope === 'files' ? (
              <div className="asset-grid">
                <div className="asset-count resource-refresh-heading">
                  <span>{assets.length} files & links</span>
                  <button
                    className="icon-button"
                    aria-label="Refresh resources"
                    title="Load or refresh resources in bulk"
                    onClick={() => openLibraryRefresh('resources')}
                  >
                    <RefreshCw size={16} />
                  </button>
                </div>
                {assets.map((a, i) => (
                  <article className="asset-card" key={`${a.id}-${i}`}>
                    <ResourceIcon resource={a} size={24} />
                    <strong>{a.name}</strong>
                    <span>
                      {a.kind} · {a.data ? 'Embedded' : 'Web link'}
                    </span>
                    {['Footprint', '3D model'].includes(a.kind) && (
                      <CadMatchBadge match={cadMatchFor(a.component, a.id)} />
                    )}
                    <button className="text-button" onClick={() => edit(a.component)}>
                      {a.component.name}
                    </button>
                    {a.data ? (
                      <div className="button-row">
                        <button
                          className="button secondary small-button"
                          onClick={() => viewMedia(a.component, a.id)}
                        >
                          Preview
                        </button>
                        <button
                          className="button secondary small-button"
                          onClick={() => download(a.data, a.name, a.mime)}
                        >
                          <Download size={14} />
                          Download
                        </button>
                      </div>
                    ) : (
                      <External url={a.url}>Open resource</External>
                    )}
                  </article>
                ))}
                {!assets.length && (
                  <div className="empty-state">
                    <FolderOpen size={38} />
                    <h3>No files here yet.</h3>
                    <p>
                      Open a component’s Files & CAD tab to attach a datasheet, add links, or fetch
                      a KiCad file.
                    </p>
                  </div>
                )}
              </div>
            ) : filtered.length ? (
              <>
                <div className="table-scroll">
                  <table className="inventory-table">
                    <thead>
                      <tr>
                        <th>
                          <label className="component-selection-heading">
                            <input
                              type="checkbox"
                              aria-label={`Select all ${filtered.length} matching components`}
                              title="Select all components matching the current search and filters, including rows not yet shown"
                              checked={selectedComponents.length === filtered.length}
                              ref={(node) => {
                                if (node)
                                  node.indeterminate =
                                    selectedComponents.length > 0 &&
                                    selectedComponents.length < filtered.length;
                              }}
                              onChange={(e) =>
                                setSelectedIds(
                                  new Set(e.target.checked ? filtered.map((c) => c.id) : []),
                                )
                              }
                            />
                            <span>
                              {filtered.length} COMPONENT{filtered.length === 1 ? '' : 'S'}
                            </span>
                          </label>
                        </th>
                        <th className="value-heading">VALUE</th>
                        <th className="category-cell">
                          <span className="resource-refresh-heading">
                            CATEGORY / PACKAGE
                            <button
                              className="icon-button"
                              aria-label="Refresh categories"
                              title="Load or refresh categories in bulk"
                              onClick={() => openLibraryRefresh('categories')}
                            >
                              <RefreshCw size={14} />
                            </button>
                          </span>
                        </th>
                        <th className="stock-cell">STOCK</th>
                        <th className="resources-heading">
                          <span className="resource-refresh-heading">
                            RESOURCES
                            <button
                              className="icon-button"
                              aria-label="Refresh resources"
                              title="Load or refresh resources in bulk"
                              onClick={() => openLibraryRefresh('resources')}
                            >
                              <RefreshCw size={14} />
                            </button>
                          </span>
                        </th>
                        <th className="open-cell">
                          <span className="sr-only">Open component</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.slice(0, limit).map((c) => (
                        <tr
                          key={c.id}
                          className={selectedIds.has(c.id) ? 'component-selected' : ''}
                        >
                          <td>
                            <div className="component-title">
                              <label className="component-select">
                                <input
                                  type="checkbox"
                                  aria-label={`Select ${c.name}`}
                                  checked={selectedIds.has(c.id)}
                                  onChange={(e) =>
                                    setSelectedIds((ids) => {
                                      const next = new Set(ids);
                                      if (e.target.checked) next.add(c.id);
                                      else next.delete(c.id);
                                      return next;
                                    })
                                  }
                                />
                              </label>
                              <button
                                className="thumbnail-trigger"
                                aria-label={`View media for ${c.name}`}
                                onClick={() => viewMedia(c)}
                              >
                                <Thumbnail component={c} db={vault.db} />
                              </button>
                              <button className="component-name" onClick={() => edit(c)}>
                                <span>
                                  <strong>{c.name}</strong>
                                  <small>
                                    {c.manufacturer ||
                                      c.description ||
                                      c.mpn ||
                                      'Add component details'}
                                  </small>
                                  {c.supplierPart && (
                                    <em>
                                      {c.supplier} {c.supplierPart}
                                    </em>
                                  )}
                                </span>
                              </button>
                            </div>
                            {cachedSupplier(c, supplierRefresh.preferences.provider) && (
                              <SupplierData
                                data={cachedSupplier(c, supplierRefresh.preferences.provider)}
                                resolutions={c.warningResolutions}
                                today={today}
                                compact
                              />
                            )}
                          </td>
                          <ComponentValue component={c} />
                          <td className="category-cell">
                            <span className="category-text">{c.category}</span>
                            <span className="package-tag">{c.package || 'Package not set'}</span>
                          </td>
                          <td className="stock-cell">
                            <span
                              className={`stock-badge ${needsRestock(c, today) ? 'low' : isLow(c) || (c.stock.mode === 'level' && c.stock.level === 'Unknown') ? 'unknown' : 'healthy'}`}
                            >
                              <span className="stock-dot" />
                              {stockLabel(c)}
                            </span>
                            {c.stock.mode === 'exact' ? (
                              <div className="quick-stock">
                                <button
                                  aria-label={`Use one ${c.name}`}
                                  disabled={c.stock.count === 0 || saving}
                                  onClick={() => adjust(c, -1)}
                                >
                                  <Minus size={12} />
                                </button>
                                <span>exact count</span>
                                <button
                                  aria-label={`Add one ${c.name}`}
                                  disabled={saving}
                                  onClick={() => adjust(c, 1)}
                                >
                                  <Plus size={12} />
                                </button>
                              </div>
                            ) : (
                              <small className="stock-description">approximate level</small>
                            )}
                            {isLow(c) && !needsRestock(c, today) && (
                              <WarningControls
                                warning={stockWarning(c)}
                                resolutions={c.warningResolutions}
                                today={today}
                                compact
                              />
                            )}
                            <small
                              className="count-status"
                              title={
                                countStatus(c, today).date
                                  ? `Last physical check: ${countStatus(c, today).date}`
                                  : 'No physical check recorded'
                              }
                            >
                              {countStatus(c, today).label}
                            </small>
                          </td>
                          <td className="resources-cell">
                            <ResourceSummary
                              component={c}
                              db={vault.db}
                              onPreview={(id) => viewMedia(c, id)}
                              onFiles={() => edit(c, 'Files & CAD')}
                            />
                          </td>
                          <td className="open-cell">
                            <button
                              className="icon-button row-open"
                              aria-label={`Edit ${c.name}`}
                              onClick={() => edit(c)}
                            >
                              <ExternalLink size={16} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {filtered.length > limit && (
                  <button
                    className="button secondary load-more"
                    onClick={() => setLimit((l) => l + 100)}
                  >
                    Show 100 more
                  </button>
                )}
              </>
            ) : (
              <div className="empty-state">
                <Cpu size={42} />
                <span className="small muted">0 components</span>
                <h3>
                  {query || components.length
                    ? 'No matching components.'
                    : 'Your next project starts here.'}
                </h3>
                <p>
                  {query || components.length
                    ? 'Try a different rating, part number, or filter.'
                    : 'Add your first part, paste a supplier link, or bring in your LCSC spreadsheet.'}
                </p>
                {!components.length && (
                  <div className="button-row">
                    <button className="button primary" onClick={() => edit(newComponent())}>
                      <Plus size={17} />
                      Add your first component
                    </button>
                    <button className="button secondary" onClick={() => setModal('import')}>
                      Import a list
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
          <footer className="workspace-footer">
            <span>
              <ProtectionIcon size={12} />
              {saving
                ? 'Saving your changes…'
                : plain
                  ? 'Anyone with the file can read this inventory.'
                  : 'Your inventory stays on this device until you share it.'}
            </span>
            <button className="text-button" onClick={() => setModal('transfer')}>
              Save, sync & export
            </button>
          </footer>
        </main>
      </div>
      {modal === 'bulk-stock' && (
        <BulkStockDialog
          components={bulkSelection}
          onClose={closeModal}
          onApply={async (reviewed) => {
            markOutOfStock(vault.db, reviewed);
            await changed();
            setSelectedIds(new Set());
            setBulkSelection([]);
            closeModal();
            setNotice(
              `${reviewed.length} components marked out of stock. Their details and resources are still in your library.`,
            );
          }}
        />
      )}
      {modal === 'media' && (
        <Modal
          title={`Media · ${editing.name}`}
          subtitle="Images, footprints, schematics and 3D models."
          onClose={closeModal}
          wide
          className="media-modal"
        >
          <div className="modal-body">
            <MediaGallery
              files={(components.find((c) => c.id === editing.id) || editing).attachmentIds
                .map((id) => vault.db.attachment(id))
                .filter(Boolean)}
              initialId={mediaId}
              preferredSymbol={editing.kicad?.symbol}
              component={components.find((c) => c.id === editing.id) || editing}
            />
          </div>
          <footer className="modal-footer">
            <button className="button secondary" onClick={() => edit(editing)}>
              Edit component & files
            </button>
            <button className="button primary" onClick={closeModal}>
              Done
            </button>
          </footer>
        </Modal>
      )}
      {['refresh-categories', 'refresh-resources'].includes(modal) && (
        <LibraryRefreshDialog
          key={modal}
          kind={modal === 'refresh-categories' ? 'categories' : 'resources'}
          components={components}
          filtered={filtered}
          selected={selectedComponents}
          refreshState={libraryRefresh}
          onClose={() => {
            libraryRefresh.cancel();
            closeModal();
          }}
          onEdit={(id) => {
            const component = components.find((c) => c.id === id);
            if (component)
              edit(component, modal === 'refresh-categories' ? 'Details' : 'Files & CAD');
          }}
        />
      )}
      {modal === 'editor' && (
        <Editor
          initial={editing}
          initialTab={editorTab}
          initialFiles={editingFiles}
          db={vault.db}
          presets={presets}
          supplierRefresh={supplierRefresh}
          onSupplierWarningResolve={onSupplierWarningResolve}
          today={today}
          onClose={closeModal}
          onSave={async (c, files, removedImages) => {
            vault.db.transaction(() => {
              const current = vault.db.records('component').find((record) => record.id === c.id);
              const ids = files.map((f) => vault.db.attach(f));
              const withImages = preserveRefreshedImages(c, editing, current, removedImages);
              vault.db.put(
                reconcileImageReferences({
                  ...preserveRefreshedCategory(withImages, editing, current),
                  supplierData: { ...c.supplierData, ...current?.supplierData },
                  warningResolutions: {
                    ...c.warningResolutions,
                    ...current?.warningResolutions,
                    stock: c.warningResolutions?.stock,
                  },
                  tags: c.tags.map((t) => t.trim()).filter(Boolean),
                  attachmentIds: [...new Set([...withImages.attachmentIds, ...ids])],
                }),
              );
            });
            await changed();
            closeModal();
            setNotice(`${c.name} saved to your inventory.`);
          }}
          onDelete={async (c) => {
            vault.db.remove(c);
            closeModal();
            try {
              await changed();
              setNotice(`${c.name} deleted.`);
            } catch (e) {
              setError(e.message);
            }
          }}
          onPreset={async (p) => {
            vault.db.put(p);
            await changed();
          }}
        />
      )}
      {modal === 'import' && (
        <ImportDialog
          existing={components}
          history={importHistory}
          onRemoveHistory={async (id) => {
            removeImportHistory(vault.db, id);
            await changed();
          }}
          onClose={closeModal}
          onDraft={(c, message, files = []) => {
            setEditing(c);
            setEditorTab('Details');
            setEditingFiles(files);
            setModal('editor');
            setNotice(message);
          }}
          onImport={async (request, signal) => {
            const { records, receipt } = await importPurchase(vault.db, request, signal);
            await changed();
            closeModal();
            setNotice(
              receipt.action === 'registered'
                ? 'Order remembered as already imported. Stock was not changed.'
                : `${records.length} component records imported. Order history saved.`,
            );
          }}
        />
      )}
      {modal === 'count' && (
        <CountDialog
          components={components}
          today={today}
          onClose={closeModal}
          onCheck={async (original, stock, estimated) => {
            const current = vault.db.records('component').find((c) => c.id === original.id);
            if (!current || current.revision !== original.revision)
              throw new Error('This component changed. Reopen the checklist and review its stock.');
            vault.db.put(checkCount({ ...current, stock }, today, today, estimated));
            await changed();
          }}
        />
      )}
      {modal === 'duplicates' && (
        <DuplicateDialog
          components={components}
          onClose={closeModal}
          onMerge={async (plan, confirmed) => {
            const saved = applyDuplicateMerge(vault.db, plan, confirmed);
            await changed();
            setNotice(
              `Duplicates merged into ${saved.name}. Review its physical stock when convenient.`,
            );
          }}
        />
      )}
      {modal === 'suppliers' && (
        <SupplierDialog
          components={components}
          refreshState={supplierRefresh}
          onClose={closeModal}
          onEdit={edit}
          onWarningResolve={onSupplierWarningResolve}
          today={today}
        />
      )}
      {modal === 'bom' && (
        <BomDialog
          db={vault.db}
          components={components}
          onClose={closeModal}
          onSaveProject={async (project) => {
            const saved = vault.db.put(project);
            await changed();
            return saved;
          }}
          onApply={async (project, plan, buildId) => {
            const result = applyBomBuild(vault.db, project, plan, buildId);
            try {
              await changed();
            } catch (e) {
              result.saveError = e.message;
            }
            return result;
          }}
        />
      )}
      {modal === 'compare' && (
        <CompareDialog vault={vault} components={components} onClose={closeModal} />
      )}
      {modal === 'transfer' && (
        <TransferDialog
          vault={vault}
          onClose={closeModal}
          onSaveFile={saveFile}
          onLock={lock}
          autoLock={autoLock}
          setAutoLock={(n) => changePreferences({ autoLock: n })}
          onMerge={async (incoming, plan, choices) => {
            if (!applyReviewedMerge(vault.db, incoming, plan, choices)) return false;
            restorePreferences(vault.db);
            await changed();
            return true;
          }}
          onChangeProtection={changeProtection}
        />
      )}
      {modal === 'presets' && (
        <Modal
          title="Component presets"
          subtitle="A head start for the parts you add most often."
          onClose={closeModal}
        >
          <div className="modal-body">
            <p className="muted">
              Apply a preset when adding a part. To create or update a custom preset, open a
              component, go to Attributes, and choose Save preset.
            </p>
            <div className="preset-list">
              {[...BUILTIN_PRESETS, ...presets].map((p) => (
                <div className="preset-item" key={p.id}>
                  <span className="preset-icon">
                    <BookmarkPlus size={21} />
                  </span>
                  <div>
                    <strong>{p.name}</strong>
                    <small>
                      {p.category}
                      {p.package ? ` · ${p.package}` : ''} · {p.attributes.length} attributes
                      {p.kind ? '' : ' · Built-in'}
                    </small>
                  </div>
                  <button
                    className="button secondary small-button"
                    onClick={() => edit(newComponent(p))}
                  >
                    Use preset
                  </button>
                  {p.kind && (
                    <button
                      className="icon-button"
                      aria-label={`Delete preset ${p.name}`}
                      onClick={async () => {
                        if (window.confirm(`Delete preset ${p.name}?`)) {
                          vault.db.remove(p);
                          try {
                            await changed();
                          } catch (e) {
                            setError(e.message);
                          }
                        }
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
