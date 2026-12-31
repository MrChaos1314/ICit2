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
import { reviewMerge, applyReviewedMerge } from '../src/lib/inventory-merge';
import { openDatabase } from '../src/lib/database';
import { encodeInventory, openInventory, PLAIN_SESSION } from '../src/lib/inventory-file';
import { createSession } from '../src/lib/crypto';
import { DEFAULT_PREFERENCES, initializePreferences } from '../src/lib/preferences';
import { newComponent } from '../src/lib/model';
import {
  stockWarning,
  supplierWarning,
  resolveWarning,
  needsRestock,
  warningState,
} from '../src/lib/warnings';
describe('SQLite inventory', () => {
  it('rejects stale automatic updates and choices before copying any attachments', async () => {
    const db = await openDatabase();
    const part = db.put({ ...newComponent(), name: 'Original' });
    const incoming = await openDatabase(db.export());
    const file = incoming.attach({ name: 'remote.txt', data: new Uint8Array([5]) });
    incoming.put({ ...part, name: 'Remote', attachmentIds: [file] });
    const plan = reviewMerge(db, incoming);
    expect(plan.updates).toHaveLength(1);
    const local = db.put({ ...part, name: 'Local' });
    expect(applyReviewedMerge(db, incoming, plan, {})).toBe(false);
    const conflict = reviewMerge(db, incoming);
    expect(conflict.conflicts).toHaveLength(1);
    db.remove(local);
    expect(applyReviewedMerge(db, incoming, conflict, { [part.id]: 'incoming' })).toBe(false);
    expect(db.records('component')).toEqual([]);
    expect(db.attachment(file)).toBeNull();
    db.close();
    incoming.close();
  });
  it('keeps preferences, identity, revisions and attachments through both protection changes', async () => {
    const db = await openDatabase();
    const aid = db.attach({ name: 'demo.bin', data: new Uint8Array([0, 1, 255]) });
    const c = db.put({ ...newComponent(), name: 'Sample', attachmentIds: [aid] });
    db.put({ ...c, notes: 'Revision two' });
    db.remove(db.put({ ...newComponent(), name: 'Old part' }));
    initializePreferences(db, { ...DEFAULT_PREFERENCES, theme: 'dark' });
    const records = db.records(undefined, true);
    const plain = await encodeInventory(db, PLAIN_SESSION);
    const copy = await openInventory(plain);
    expect(copy.session).toBe(PLAIN_SESSION);
    expect(copy.db.id).toBe(db.id);
    expect(copy.db.records(undefined, true)).toEqual(records);
    const protectedBytes = await encodeInventory(
      copy.db,
      await createSession('test', 'new-test-password'),
    );
    const reopened = await openInventory(protectedBytes, 'test', 'new-test-password');
    expect(reopened.db.id).toBe(db.id);
    expect(reopened.db.records(undefined, true)).toEqual(records);
    expect(reopened.db.attachment(aid)).toEqual(db.attachment(aid));
    reopened.db.close();
    copy.db.close();
    db.close();
  });
  it('rejects missing keys, damaged files and unmarked SQLite instead of defaulting to plaintext', async () => {
    const db = await openDatabase();
    await expect(encodeInventory(db, undefined)).rejects.toThrow();
    await expect(openInventory(db.export())).rejects.toThrow('not a supported');
    const file = await encodeInventory(db, PLAIN_SESSION);
    await expect(openInventory(file.slice(0, 40))).rejects.toThrow('Invalid unencrypted');
    const damaged = file.slice();
    damaged.fill(0, 24);
    await expect(openInventory(damaged)).rejects.toThrow();
    const protectedBytes = await encodeInventory(
      db,
      await createSession('test', 'new-test-password'),
    );
    protectedBytes[protectedBytes.length - 1] ^= 1;
    await expect(openInventory(protectedBytes, 'test', 'new-test-password')).rejects.toThrow(
      'Unable to unlock',
    );
    db.close();
  });
  it('persists warning preferences and retires them when the condition is resolved', async () => {
    const db = await openDatabase();
    let c = {
      ...newComponent(),
      name: 'Warning test',
      stock: { mode: 'exact', count: 1, lowAt: 3, level: 'Unknown' },
      supplierData: {
        LCSC: {
          provider: 'LCSC',
          availability: 'Out of stock',
          quantity: 0,
          checkedAt: '2026-10-03T12:00:00Z',
        },
      },
    };
    c.warningResolutions = {
      stock: resolveWarning(stockWarning(c), { mode: 'later', date: '2026-10-05' }, '2026-10-03'),
      'supplier:LCSC': resolveWarning(supplierWarning(c.supplierData.LCSC), { mode: 'accepted' }),
    };
    db.put(c);
    const reopened = await openDatabase(db.export());
    c = reopened.records('component')[0];
    expect(needsRestock(c, '2026-10-04')).toBe(false);
    expect(needsRestock(c, '2026-10-05')).toBe(true);
    expect(warningState(supplierWarning(c.supplierData.LCSC), c.warningResolutions).status).toBe(
      'accepted',
    );
    c = reopened.put({
      ...c,
      stock: { ...c.stock, count: 10 },
      supplierData: { LCSC: { ...c.supplierData.LCSC, availability: 'In stock', quantity: 10 } },
    });
    expect(c.warningResolutions).toEqual({});
    c = reopened.put({ ...c, stock: { ...c.stock, count: 1 } });
    expect(needsRestock(c)).toBe(true);
    reopened.close();
    db.close();
  });
  it('preserves records, attachments, presets, and deletion history across export/reopen', async () => {
    const db = await openDatabase();
    const file = new Uint8Array([0, 1, 2, 255, 128]);
    const id = db.attach({ name: 'part.step', kind: '3D model', data: file });
    const c = db.put({ ...newComponent(), name: 'Component', attachmentIds: [id] });
    db.put({ id: 'p1', kind: 'preset', name: 'My preset', attributes: [] });
    const reopened = await openDatabase(db.export());
    expect(reopened.id).toBe(db.id);
    expect(reopened.attachment(id).data).toEqual(file);
    expect(reopened.attachmentInfo(id)).toEqual({
      id,
      name: 'part.step',
      kind: '3D model',
      mime: 'application/octet-stream',
      size: 5,
    });
    expect(reopened.attachmentInfo('missing')).toBeNull();
    expect(reopened.records('component')[0].name).toBe('Component');
    expect(reopened.records('preset')).toHaveLength(1);
    reopened.remove(c);
    expect(reopened.records('component')).toHaveLength(0);
    expect(reopened.records('component', true)[0].deleted).toBe(true);
    reopened.close();
    db.close();
  });
  it('rolls back an import atomically if any record is invalid', async () => {
    const db = await openDatabase();
    expect(() =>
      db.transaction(() => {
        db.put({ ...newComponent(), name: 'Valid' });
        db.put(newComponent());
      }),
    ).toThrow('needs a name');
    expect(db.records()).toHaveLength(0);
    db.close();
  });
});

it('rolls back the entire oversized change and still saves the previous inventory', async () => {
  const db = await openDatabase();
  try {
    const data = new Uint8Array(20 * 1024 * 1024);
    const ids = Array.from({ length: 9 }, (_, i) => db.attach({ name: i + '.bin', data }));
    const original = db.put({ ...newComponent(), name: 'Large part', attachmentIds: ids });
    // Export closes and reopens the sql.js connection. The limit must survive that.
    expect(encodeInventory(db, PLAIN_SESSION).length).toBeGreaterThan(data.length * 9);
    expect(() =>
      db.transaction(() => {
        db.put({ ...original, name: 'Should roll back' });
        db.attach({ id: 'overflow', name: 'last.bin', data });
      }),
    ).toThrow(/200 MB/);
    expect(db.attachmentInfo('overflow')).toBeNull();
    expect(db.records('component')).toEqual([original]);
    db.put({ ...original, name: 'Still editable' });
    expect(encodeInventory(db, PLAIN_SESSION).length).toBeLessThan(200 * 1024 * 1024);
  } finally {
    db.close();
  }
}, 30000);
