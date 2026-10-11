import { PROVIDERS, readRefreshPreferences, REFRESH_PREFS_KEY } from './supplier-refresh';

export const PREFERENCES_ID = 'inventory-preferences';
export const SIDEBAR_GROUPS = ['workbench', 'categories', 'tools'];
const LOCK_MINUTES = [0, 5, 15, 30];
export const DEFAULT_PREFERENCES = {
  theme: 'light',
  autoLock: 15,
  sidebar: { workbench: false, categories: false, tools: false },
  supplierRefresh: { onOpen: false, provider: 'per-part' },
};

export function readDevicePreferences(storage) {
  const values = structuredClone(DEFAULT_PREFERENCES);
  try {
    storage ||= globalThis.localStorage;
    values.theme = storage.getItem('icit2-theme') === 'dark' ? 'dark' : 'light';
    const minutes = Number(storage.getItem('icit2-lock-minutes') ?? 15);
    if (LOCK_MINUTES.includes(minutes)) values.autoLock = minutes;
    for (const id of SIDEBAR_GROUPS)
      values.sidebar[id] = storage.getItem(`icit2-nav-${id}`) === 'collapsed';
    values.supplierRefresh = readRefreshPreferences(storage);
  } catch {
    // Device storage is only a fallback for inventories without saved preferences.
  }
  return values;
}

export function cacheDevicePreferences(values) {
  try {
    localStorage.setItem('icit2-theme', values.theme);
    localStorage.setItem('icit2-lock-minutes', String(values.autoLock));
    localStorage.setItem(REFRESH_PREFS_KEY, JSON.stringify(values.supplierRefresh));
    for (const id of SIDEBAR_GROUPS)
      localStorage.setItem(`icit2-nav-${id}`, values.sidebar[id] ? 'collapsed' : 'expanded');
  } catch {
    // The encrypted inventory remains authoritative when device storage is unavailable.
  }
}

export function validatePreferences(record) {
  const p = record.values;
  if (
    record.id !== PREFERENCES_ID ||
    record.kind !== 'preferences' ||
    record.deleted ||
    !p ||
    !['light', 'dark'].includes(p.theme) ||
    !LOCK_MINUTES.includes(p.autoLock) ||
    !SIDEBAR_GROUPS.every((id) => typeof p.sidebar?.[id] === 'boolean') ||
    typeof p.supplierRefresh?.onOpen !== 'boolean' ||
    !['per-part', ...PROVIDERS].includes(p.supplierRefresh.provider)
  )
    throw new Error('Invalid inventory preferences.');
  return record;
}

export function inventoryPreferences(db) {
  return db.records('preferences')[0]?.values;
}

export function initializePreferences(db, values) {
  if (inventoryPreferences(db)) return false;
  db.put({ id: PREFERENCES_ID, kind: 'preferences', name: 'Inventory preferences', values });
  return true;
}

export function updatePreferences(db, patch) {
  const record = db.records('preferences')[0];
  if (!record) throw new Error('Inventory preferences have not been initialized.');
  const values = {
    ...record.values,
    ...patch,
    sidebar: { ...record.values.sidebar, ...patch.sidebar },
    supplierRefresh: { ...record.values.supplierRefresh, ...patch.supplierRefresh },
  };
  return db.put({ ...record, values }).values;
}

export function preferencesSummary(values) {
  const collapsed = SIDEBAR_GROUPS.filter((id) => values.sidebar[id]);
  return [
    `${values.theme === 'dark' ? 'Dark' : 'Light'} theme`,
    values.autoLock ? `lock after ${values.autoLock} minutes` : 'manual locking',
    collapsed.length ? `collapsed: ${collapsed.join(', ')}` : 'all sidebar sections expanded',
    `supplier: ${values.supplierRefresh.provider === 'per-part' ? 'each part’s supplier' : values.supplierRefresh.provider}`,
    `refresh on open: ${values.supplierRefresh.onOpen ? 'on' : 'off'}`,
  ].join(' · ');
}
