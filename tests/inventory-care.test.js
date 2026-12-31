import { describe, expect, it, vi } from 'vitest';
import { fileURLToPath } from 'node:url';
import * as XLSX from 'xlsx';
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
import { newComponent, mergePlan } from '../src/lib/model';
import { readWorkbook, mapImportRows, duplicateOf } from '../src/lib/importers';
import {
  importIdentity,
  applyInventoryImport,
  buildInventoryImport,
  commitInventoryImport,
  inspectImport,
  detectedOrder,
  removeImportHistory,
} from '../src/lib/import-history';
import { checkCount, countStatus } from '../src/lib/counting';
import { duplicateGroups, planDuplicateMerge, applyDuplicateMerge } from '../src/lib/duplicates';
import { markOutOfStock } from '../src/lib/bulk-stock';

const header = 'LCSC Part Number,Manufacturer Part Number,Manufacturer,Quantity';
const csv = `${header}\nC111,TEST1,Maker,10\nC222,TEST2,Maker,20`;
async function request(text = csv, filename = 'order.csv') {
  const bytes = typeof text === 'string' ? new TextEncoder().encode(text) : text;
  const wb = readWorkbook(bytes),
    rows = mapImportRows(wb.rows, wb.mapping);
  return {
    rows,
    identity: await importIdentity(bytes, wb, rows, 'LCSC', filename),
    duplicateMode: 'add-stock',
    acknowledgeExisting: true,
  };
}
const part = (name = 'Part', count = 5) => ({
  ...newComponent(),
  name,
  mpn: 'TEST',
  supplier: 'LCSC',
  supplierPart: 'C1',
  manufacturer: 'Maker',
  package: 'SOIC-8',
  stock: { mode: 'exact', count, lowAt: 2, level: 'Unknown' },
});

describe('bulk owned-stock changes', () => {
  it('empties exact and approximate stock while retaining resources, supplier data and unselected parts', async () => {
    const db = await openDatabase();
    const id = db.attach({ name: 'part.pdf', kind: 'Datasheet', data: new Uint8Array([1, 2]) });
    const a = db.put(
      checkCount({ ...part('Exact'), attachmentIds: [id] }, '2026-10-03', '2026-10-03'),
    );
    const b = db.put({
      ...part('Approximate', 99),
      stock: { ...part().stock, mode: 'level', count: 99, level: 'Plenty' },
    });
    const spare = db.put(part('Unselected', 13));
    // A supplier refresh during review should survive a stock-only update.
    const fresh = db.put({
      ...a,
      description: 'Latest details',
      supplierData: { LCSC: { availability: 'In stock', quantity: 500 } },
    });
    expect(markOutOfStock(db, [a, a, b])).toBe(2);
    const records = new Map(db.records('component').map((c) => [c.id, c]));
    expect(records.get(a.id)).toMatchObject({
      description: fresh.description,
      stock: { mode: 'exact', count: 0, lowAt: 2 },
      attachmentIds: [id],
      supplierData: fresh.supplierData,
      countCheck: { confidence: 'unverified' },
    });
    expect(records.get(a.id).revision).not.toBe(a.revision);
    expect(records.get(b.id).stock).toMatchObject({ mode: 'level', count: 0, level: 'Empty' });
    expect(records.get(spare.id)).toEqual(spare);
    expect(db.attachment(id).data).toEqual(new Uint8Array([1, 2]));
    const empty = records.get(a.id);
    expect(markOutOfStock(db, [empty])).toBe(0);
    expect(db.records('component').find((c) => c.id === a.id).revision).toBe(empty.revision);
    const reopened = await openDatabase(db.export());
    expect(reopened.records('component')).toEqual(db.records('component'));
    reopened.close();
    db.close();
  });
  it('rejects stale quantities or removed components before touching any selected stock', async () => {
    const db = await openDatabase(),
      a = db.put(part('A')),
      b = db.put(part('B'));
    const changed = db.put({ ...b, stock: { ...b.stock, count: 8 } });
    expect(() => markOutOfStock(db, [a, b])).toThrow('stock changed');
    expect(db.records('component').find((c) => c.id === a.id)).toEqual(a);
    db.remove(changed);
    expect(() => markOutOfStock(db, [a, changed])).toThrow('removed');
    expect(db.records('component')).toEqual([a]);
    db.close();
  });
  it('rolls back the whole batch if a later write fails', async () => {
    const db = await openDatabase(),
      a = db.put(part('A')),
      b = db.put(part('B'));
    const put = db.put;
    db.put = (record) => {
      if (record.id === b.id) throw new Error('Write failed');
      return put(record);
    };
    expect(() => markOutOfStock(db, [a, b])).toThrow('Write failed');
    expect(db.records('component')).toEqual([a, b]);
    db.close();
  });
});

describe('file and order import history', () => {
  it('refuses a prepared order after a concurrent stock edit', async () => {
    const db = await openDatabase();
    const req = await request();
    const c = db.put(req.rows[0].component);
    const version = db.generation;
    const plan = buildInventoryImport([c], [], req);
    db.put({ ...c, stock: { ...c.stock, count: 21 } });
    expect(() => commitInventoryImport(db, plan, version)).toThrow('Inventory changed');
    expect(db.records('component').map((c) => c.stock.count)).toEqual([21]);
    expect(db.records('import')).toEqual([]);
    db.close();
  });
  it('forgets a receipt without touching stock, persists removal, and allows a reviewed reimport', async () => {
    const db = await openDatabase(),
      req = await request();
    const { receipt } = applyInventoryImport(db, req);
    const components = db.records('component');
    const deleted = removeImportHistory(db, receipt.id);
    expect(deleted.deleted).toBe(true);
    expect(deleted.ancestors).toContain(receipt.revision);
    expect(removeImportHistory(db, receipt.id)).toEqual(deleted);
    expect(db.records('component')).toEqual(components);
    const reopened = await openDatabase(db.export());
    expect(reopened.records('import')).toEqual([]);
    expect(inspectImport(req.identity, '', reopened.records('import', true)).used.size).toBe(0);
    expect(() => applyInventoryImport(reopened, { ...req, duplicateMode: 'skip' })).toThrow(
      'Use “Add quantities to existing stock”',
    );
    expect(() => applyInventoryImport(reopened, { ...req, acknowledgeExisting: false })).toThrow(
      'new purchase',
    );
    expect(reopened.records('component')).toEqual(components);
    const repeated = applyInventoryImport(reopened, req);
    expect(repeated.receipt.id).not.toBe(receipt.id);
    expect(reopened.records('component').map((c) => c.stock.count)).toEqual([20, 40]);
    expect(() => applyInventoryImport(reopened, req)).toThrow('already imported');
    expect(reopened.records('import')).toHaveLength(1);
    db.close();
    reopened.close();
  });
  it('syncs receipt removal and does not restore it when merging an older inventory', async () => {
    const db = await openDatabase(),
      req = await request();
    req.rows.forEach((r) => db.put(r.component));
    const { receipt } = applyInventoryImport(db, { ...req, registerOnly: true });
    const older = await openDatabase(db.export()),
      components = db.records('component');
    removeImportHistory(db, receipt.id);
    expect(mergePlan(db.records(undefined, true), older.records(undefined, true))).toMatchObject({
      updates: [],
      conflicts: [],
    });
    const plan = mergePlan(older.records(undefined, true), db.records(undefined, true));
    expect(plan.conflicts).toEqual([]);
    expect(plan.updates).toHaveLength(1);
    plan.updates.forEach((r) => older.put(r, true));
    expect(older.records('import')).toEqual([]);
    expect(older.records('component')).toEqual(components);
    applyInventoryImport(older, req);
    expect(older.records('component').map((c) => c.stock.count)).toEqual([20, 40]);
    db.close();
    older.close();
  });
  it('removes only the chosen partial receipt and refuses component or unknown IDs', async () => {
    const db = await openDatabase(),
      req = await request();
    req.rows[1].selected = false;
    const first = applyInventoryImport(db, req).receipt;
    req.rows[1].selected = true;
    const second = applyInventoryImport(db, req).receipt;
    const components = db.records('component');
    expect(() => removeImportHistory(db, components[0].id)).toThrow('not found');
    expect(() => removeImportHistory(db, 'missing')).toThrow('not found');
    removeImportHistory(db, first.id);
    expect(db.records('component')).toEqual(components);
    const check = inspectImport(req.identity, '', db.records('import'));
    expect(check.receipts).toEqual([second]);
    expect(check.used.has(req.identity.keys[0])).toBe(false);
    expect(check.used.has(req.identity.keys[1])).toBe(true);
    applyInventoryImport(db, req);
    expect(db.records('component').map((c) => c.stock.count)).toEqual([20, 20]);
    db.close();
  });
  it('does not add a purchase to an arbitrary record when several existing parts match', async () => {
    const db = await openDatabase(),
      req = await request();
    db.put(req.rows[0].component);
    db.put({ ...req.rows[0].component, id: crypto.randomUUID() });
    expect(() => applyInventoryImport(db, req)).toThrow('more than one existing record');
    expect(db.records('component').map((c) => c.stock.count)).toEqual([10, 10]);
    expect(db.records('import')).toHaveLength(0);
    db.close();
  });
  it('blocks the same file after renaming, quantity preview edits, and a save/reopen', async () => {
    const db = await openDatabase(),
      req = await request();
    applyInventoryImport(db, req);
    const reopened = await openDatabase(db.export()),
      renamed = await request(csv, 'renamed.csv');
    renamed.rows[0].component.stock.count = 99;
    expect(() => applyInventoryImport(reopened, renamed)).toThrow('already imported');
    expect(reopened.records('component').map((c) => c.stock.count)).toEqual([10, 20]);
    expect(reopened.records('import')).toHaveLength(1);
    db.close();
    reopened.close();
  });
  it('recognizes reordered rows, CSV formatting changes, and an Excel re-export', async () => {
    const db = await openDatabase();
    applyInventoryImport(db, await request());
    const reversed = `${header}\r\nC222,TEST2,Maker,20\r\nC111,TEST1,Maker,10\r\n`;
    const other = await request(reversed);
    expect(() => applyInventoryImport(db, other)).toThrow('already imported');
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet(
        reversed
          .trim()
          .split('\r\n')
          .map((l) => l.split(',')),
      ),
      'Re-export',
    );
    const excel = await request(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), 'again.xlsx');
    expect(() => applyInventoryImport(db, excel)).toThrow('already imported');
    db.close();
  });
  it('allows remaining rows after a partial import, including reordered repeats of the same SKU', async () => {
    const db = await openDatabase(),
      req = await request(`${header}\nC111,TEST1,Maker,10\nC111,TEST1,Maker,30`);
    req.rows[1].selected = false;
    applyInventoryImport(db, req);
    const second = await request(
      `${header}\nC111,TEST1,Maker,30\nC111,TEST1,Maker,10`,
      'renamed.csv',
    );
    applyInventoryImport(db, second);
    expect(db.records('component')[0].stock.count).toBe(40);
    expect(db.records('import')).toHaveLength(2);
    expect(() => applyInventoryImport(db, second)).toThrow('already imported');
    db.close();
  });
  it('leaves repeated lines open when skipped, and adds them exactly once', async () => {
    const req = await request(`${header}\nC111,TEST1,Maker,5\nC111,TEST1,Maker,7`);
    for (const duplicateMode of ['skip', 'add-stock', 'separate']) {
      const db = await openDatabase();
      const { receipt, records } = applyInventoryImport(db, { ...req, duplicateMode });
      if (duplicateMode === 'skip') {
        expect(records[0].stock.count).toBe(5);
        expect(receipt.rowNumbers).toEqual([2]);
        expect(applyInventoryImport(db, req).receipt.rowNumbers).toEqual([3]);
      } else expect(receipt.rowNumbers).toEqual([2, 3]);
      expect(db.records('component').map((c) => c.stock.count)).toEqual(
        duplicateMode === 'separate' ? [5, 7] : [12],
      );
      expect(() => applyInventoryImport(db, req)).toThrow('already imported');
      db.close();
    }
  });
  it('resumes only the remaining lines of a confirmed identical purchase after reopening', async () => {
    const db = await openDatabase();
    const req = await request();
    applyInventoryImport(db, { ...req, orderReference: 'A' });
    const repeat = { ...req, orderReference: 'B' };
    applyInventoryImport(db, {
      ...repeat,
      differentOrder: true,
      rows: req.rows.map((r, i) => ({ ...r, selected: i === 0 })),
    });
    const reopened = await openDatabase(db.export());
    db.close();
    const check = inspectImport(req.identity, ' b ', reopened.records('import'));
    expect([...check.usedRowNumbers]).toEqual([2]);
    expect(applyInventoryImport(reopened, repeat).receipt.rowNumbers).toEqual([3]);
    expect(reopened.records('component').map((c) => c.stock.count)).toEqual([20, 40]);
    for (const ref of ['A', 'B', 'C'])
      expect(() => applyInventoryImport(reopened, { ...req, orderReference: ref })).toThrow(
        'already imported',
      );
    reopened.close();
  });
  it('recognizes the same order reference with modified quantities and permits genuinely new order lines', async () => {
    const db = await openDatabase(),
      req = await request(`${header}\nC111,TEST1,Maker,10`);
    req.orderReference = 'ORDER-A';
    applyInventoryImport(db, req);
    const changed = await request(`${header}\nC111,TEST1,Maker,99\nC333,TEST3,Maker,7`);
    changed.orderReference = ' order-a ';
    applyInventoryImport(db, changed);
    expect(db.records('component').map((c) => c.stock.count)).toEqual([10, 7]);
    expect(db.records('import')[1].lineKeys).toHaveLength(1);
    db.close();
  });
  it('requires an explicit different-order confirmation and a unique reference for identical purchases', async () => {
    const db = await openDatabase(),
      req = await request();
    req.orderReference = 'ORDER-A';
    applyInventoryImport(db, req);
    expect(() => applyInventoryImport(db, { ...req, orderReference: 'ORDER-B' })).toThrow(
      'already imported',
    );
    expect(() => applyInventoryImport(db, { ...req, differentOrder: true })).toThrow(
      'unique order reference',
    );
    expect(() =>
      applyInventoryImport(db, { ...req, orderReference: '', differentOrder: true }),
    ).toThrow('unique order reference');
    applyInventoryImport(db, { ...req, orderReference: 'ORDER-B', differentOrder: true });
    expect(db.records('component').map((c) => c.stock.count)).toEqual([20, 40]);
    db.close();
  });
  it('registers old imports without stock changes and requires purchase review before adding matching stock', async () => {
    const db = await openDatabase(),
      req = await request();
    req.rows.forEach((r) => db.put(r.component));
    expect(() => applyInventoryImport(db, { ...req, acknowledgeExisting: false })).toThrow(
      'new purchase',
    );
    const result = applyInventoryImport(db, { ...req, registerOnly: true });
    expect(result.receipt.action).toBe('registered');
    expect(result.records).toEqual([]);
    expect(db.records('component').map((c) => c.stock.count)).toEqual([10, 20]);
    expect(() => applyInventoryImport(db, req)).toThrow('already imported');
    db.close();
  });
  it('rolls back both stock and receipt if a selected row is invalid', async () => {
    const db = await openDatabase(),
      req = await request();
    req.rows[1].component.stock.count = -1;
    expect(() => applyInventoryImport(db, req)).toThrow('Quantity');
    expect(db.records()).toHaveLength(0);
    db.close();
  });
  it('shares import checks through the normal inventory merge', async () => {
    const db = await openDatabase(),
      other = await openDatabase(db.export()),
      req = await request();
    applyInventoryImport(db, req);
    const merge = mergePlan(other.records(), db.records());
    merge.updates.forEach((r) => other.put(r, true));
    expect(inspectImport(req.identity, '', other.records('import')).used.size).toBe(2);
    expect(() => applyInventoryImport(other, req)).toThrow('already imported');
    db.close();
    other.close();
  });
  it('detects order-reference columns but never guesses from a product number', () => {
    expect(
      detectedOrder(
        readWorkbook(new TextEncoder().encode('Order Number,MPN,Quantity\nORDER-A,TEST,1')),
      ),
    ).toBe('ORDER-A');
    expect(detectedOrder(readWorkbook(new TextEncoder().encode(csv)))).toBe('');
  });
});
describe('count confidence', () => {
  it('starts unverified, records exact or estimated checks, and becomes overdue by local calendar date', () => {
    const c = part();
    expect(countStatus(c, '2026-10-03').needsCheck).toBe(true);
    const verified = checkCount(
      { ...c, countCheck: { confidence: 'unverified', intervalDays: 2 } },
      '2026-10-03',
      '2026-10-03',
    );
    expect(countStatus(verified, '2026-10-04').label).toBe('Verified count');
    expect(countStatus(verified, '2026-10-05').label).toBe('Count check overdue');
    expect(checkCount(c, '2026-10-03', '2026-10-03', true).countCheck.confidence).toBe('estimated');
    expect(
      checkCount(
        { ...c, stock: { ...c.stock, mode: 'level', level: 'A few' } },
        '2026-10-03',
        '2026-10-03',
      ).countCheck.confidence,
    ).toBe('estimated');
    for (const date of ['2027-02-30', '2026-10-04', ''])
      expect(() => checkCount(c, date, '2026-10-03')).toThrow('valid count date');
  });
  it('persists checks, keeps them on metadata edits, and invalidates them on quantity changes', async () => {
    const db = await openDatabase();
    let c = db.put(checkCount(part(), '2026-10-03', '2026-10-03'));
    c = db.put({ ...c, notes: 'Edited note' });
    expect(c.countCheck.confidence).toBe('verified');
    c = db.put({ ...c, stock: { ...c.stock, count: 4 } });
    expect(c.countCheck).toMatchObject({
      confidence: 'unverified',
      date: '2026-10-03',
      stock: { count: 5 },
    });
    c = db.put(checkCount(c, '2026-10-03', '2026-10-03'));
    const reopened = await openDatabase(db.export());
    expect(reopened.records('component')[0].countCheck.confidence).toBe('verified');
    db.close();
    reopened.close();
  });
});
describe('reviewed duplicate cleanup', () => {
  it('finds shared identifiers without confusing two unidentified records', () => {
    const a = part(),
      b = { ...part(), manufacturer: 'Other maker' },
      blank1 = { ...newComponent(), name: 'Blank' },
      blank2 = { ...newComponent(), name: 'Blank' };
    expect(duplicateGroups([a, b, blank1, blank2])).toEqual([[a, b]]);
    expect(planDuplicateMerge([a, b], a.id, { stockMode: 'keep' }).warnings.join()).toContain(
      'manufacturer',
    );
  });
  it('keeps one stock count by default, retains files, metadata, links and supplier identifiers, and updates BOM selections', async () => {
    const db = await openDatabase();
    const aid = db.attach({ name: 'a.pdf', kind: 'Datasheet', data: new Uint8Array([1]) }),
      bid = db.attach({ name: 'b.step', kind: '3D model', data: new Uint8Array([2]) });
    const a = db.put({ ...part('Kept'), attachmentIds: [aid], description: 'A', notes: 'first' });
    const b = db.put({
      ...part('Duplicate', 8),
      supplier: 'Mouser',
      supplierPart: 'M1',
      attachmentIds: [bid],
      kicad: { matches: { [bid]: { quality: 'nearest', basis: 'Retained CAD assessment' } } },
      description: 'B',
      notes: 'second',
      links: [{ id: 'link', kind: 'Product', url: 'https://www.mouser.com/ProductDetail/test' }],
    });
    db.put({
      id: 'project',
      kind: 'project',
      name: 'Board',
      rows: [
        {
          id: 'line',
          references: 'U1',
          value: '',
          quantity: '1',
          componentId: b.id,
          skip: false,
          approved: true,
        },
      ],
    });
    const plan = planDuplicateMerge([a, b], a.id, { stockMode: 'keep' });
    expect(() => applyDuplicateMerge(db, plan, false)).toThrow('confirm');
    const c = applyDuplicateMerge(db, plan, true);
    expect(c.stock.count).toBe(5);
    expect(c.attachmentIds).toEqual([aid, bid]);
    expect(c.kicad.matches[bid].basis).toBe('Retained CAD assessment');
    expect(c.notes).toContain('second');
    expect(c.attributes).toContainEqual({
      name: 'Merged description',
      value: 'B',
      help: 'From Duplicate',
    });
    expect(duplicateOf(b, [c]).id).toBe(a.id);
    expect(c.links).toHaveLength(1);
    expect(db.records('component')).toHaveLength(1);
    expect(db.records('component', true).find((r) => r.id === b.id)).toMatchObject({
      deleted: true,
      mergedInto: a.id,
    });
    expect(db.records('project')[0].rows[0]).toMatchObject({ componentId: a.id, approved: false });
    db.close();
  });
  it('requires separate-stock confirmation for sums and rejects approximate or overflowing sums', () => {
    const a = part(),
      b = part();
    expect(() => planDuplicateMerge([a, b], a.id, { stockMode: 'sum' })).toThrow(
      'separate physical',
    );
    expect(
      planDuplicateMerge([a, b], a.id, { stockMode: 'sum', separateStock: true }).component.stock
        .count,
    ).toBe(10);
    expect(() =>
      planDuplicateMerge([a, { ...b, stock: { ...b.stock, mode: 'level' } }], a.id, {
        stockMode: 'sum',
        separateStock: true,
      }),
    ).toThrow('cannot be added');
    expect(() =>
      planDuplicateMerge(
        [a, { ...b, stock: { ...b.stock, count: Number.MAX_SAFE_INTEGER } }],
        a.id,
        { stockMode: 'sum', separateStock: true },
      ),
    ).toThrow('Quantity');
  });
  it('rejects stale duplicate previews and rolls back if project relinking fails', async () => {
    const db = await openDatabase(),
      a = db.put(part()),
      b = db.put(part());
    const stale = planDuplicateMerge([a, b], a.id, { stockMode: 'keep' });
    const changed = db.put({ ...a, notes: 'new' });
    expect(() => applyDuplicateMerge(db, stale, true)).toThrow('changed');
    db.put({
      id: 'p',
      kind: 'project',
      name: 'Board',
      rows: [
        { id: 'l', references: 'U1', value: '', quantity: '1', componentId: b.id, skip: false },
      ],
    });
    const put = db.put;
    db.put = (r) => {
      if (r.kind === 'project') throw new Error('test write failure');
      return put(r);
    };
    expect(() =>
      applyDuplicateMerge(db, planDuplicateMerge([changed, b], a.id, { stockMode: 'keep' }), true),
    ).toThrow('write failure');
    expect(db.records('component')).toHaveLength(2);
    db.close();
  });
});
