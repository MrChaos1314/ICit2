import { describe, it, expect, vi } from 'vitest';
import { fileURLToPath } from 'node:url';
vi.mock('sql.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    default: () =>
      actual.default({
        locateFile: (name) =>
          fileURLToPath(new URL(`../node_modules/sql.js/dist/${name}`, import.meta.url)),
      }),
  };
});
import { openDatabase } from '../src/lib/database';
import { createSession, seal, unseal } from '../src/lib/crypto';
import { newComponent, mergePlan, resolveConflict } from '../src/lib/model';
import {
  DEFAULT_PREFERENCES,
  readDevicePreferences,
  initializePreferences,
  inventoryPreferences,
  updatePreferences,
} from '../src/lib/preferences';

describe('inventory preferences', () => {
  it('uses safe defaults when legacy device storage is unavailable or malformed', () => {
    expect(
      readDevicePreferences({
        getItem() {
          throw new Error('Storage blocked');
        },
      }),
    ).toEqual(DEFAULT_PREFERENCES);
    expect(readDevicePreferences({ getItem: () => 'bad' })).toEqual(DEFAULT_PREFERENCES);
    const values = {
      'icit2-theme': 'dark',
      'icit2-lock-minutes': '30',
      'icit2-nav-categories': 'collapsed',
      'icit2-supplier-refresh': '{"onOpen":true,"provider":"Mouser"}',
    };
    expect(readDevicePreferences({ getItem: (key) => values[key] ?? null })).toEqual({
      theme: 'dark',
      autoLock: 30,
      sidebar: { workbench: false, categories: true, tools: false },
      supplierRefresh: { onOpen: true, provider: 'Mouser' },
    });
  });

  it('adopts legacy settings once and preserves preferences and stock through encrypted transfer', async () => {
    const db = await openDatabase();
    const component = db.put({ ...newComponent(), name: 'Unchanged stock' });
    const values = { ...structuredClone(DEFAULT_PREFERENCES), theme: 'dark', autoLock: 5 };
    expect(initializePreferences(db, values)).toBe(true);
    const original = db.records('preferences')[0];
    expect(initializePreferences(db, DEFAULT_PREFERENCES)).toBe(false);
    expect(db.records('preferences')[0]).toEqual(original);
    updatePreferences(db, {
      sidebar: { tools: true },
      supplierRefresh: { provider: 'DigiKey', onOpen: true },
    });
    const bytes = await seal(db.export(), await createSession('test', 'preferences-test-password'));
    expect(Buffer.from(bytes).includes(Buffer.from('inventory-preferences'))).toBe(false);
    const opened = await unseal(bytes, 'test', 'preferences-test-password');
    const other = await openDatabase(opened.bytes);
    expect(inventoryPreferences(other)).toEqual({
      ...values,
      sidebar: { workbench: false, categories: false, tools: true },
      supplierRefresh: { provider: 'DigiKey', onOpen: true },
    });
    expect(other.records('component')).toEqual([component]);
    other.close();
    db.close();
  });

  it('merges sequential changes and requires review of concurrent preference sets', async () => {
    const local = await openDatabase();
    initializePreferences(local, DEFAULT_PREFERENCES);
    const incoming = await openDatabase(local.export());
    updatePreferences(incoming, { theme: 'dark' });
    let plan = mergePlan(local.records(), incoming.records());
    expect(plan.conflicts).toEqual([]);
    expect(plan.updates).toHaveLength(1);
    plan.updates.forEach((record) => local.put(record, true));
    updatePreferences(local, { autoLock: 5 });
    updatePreferences(incoming, { supplierRefresh: { provider: 'LCSC', onOpen: true } });
    plan = mergePlan(local.records(), incoming.records());
    expect(plan.conflicts).toHaveLength(1);
    const conflict = plan.conflicts[0];
    local.put(resolveConflict(conflict.local, conflict.incoming, 'incoming'), true);
    expect(inventoryPreferences(local)).toEqual(inventoryPreferences(incoming));
    expect(mergePlan(local.records(), incoming.records())).toEqual({ updates: [], conflicts: [] });
    incoming.close();
    local.close();
  });

  it('rejects invalid preferences on writes and when opening an imported database', async () => {
    const db = await openDatabase();
    initializePreferences(db, DEFAULT_PREFERENCES);
    for (const patch of [
      { autoLock: -1 },
      { autoLock: '15' },
      { theme: 'unknown' },
      { sidebar: { tools: 'false' } },
      { supplierRefresh: { onOpen: 'true' } },
      { supplierRefresh: { provider: 'unsupported' } },
    ])
      expect(() => updatePreferences(db, patch)).toThrow('Invalid inventory preferences');
    const record = db.records('preferences')[0];
    expect(() => db.remove(record)).toThrow('Invalid inventory preferences');
    expect(() => db.put({ ...record, id: 'another-preference-record' })).toThrow(
      'Invalid inventory preferences',
    );
    db.db.run('UPDATE records SET data=? WHERE id=?', [
      JSON.stringify({
        ...record,
        values: { ...record.values, supplierRefresh: { onOpen: 'true', provider: 'LCSC' } },
      }),
      record.id,
    ]);
    await expect(openDatabase(db.export())).rejects.toThrow('Invalid inventory preferences');
    db.close();
  });
});
