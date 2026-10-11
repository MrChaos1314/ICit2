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
import { newComponent } from '../src/lib/model';
import {
  stockWarning,
  supplierWarning,
  resolveWarning,
  needsRestock,
  warningState,
} from '../src/lib/warnings';
describe('SQLite inventory', () => {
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
