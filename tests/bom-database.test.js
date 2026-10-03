import { describe, expect, it, vi } from 'vitest';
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
import { newComponent, mergePlan } from '../src/lib/model';
import { reviewBom, applyBomBuild } from '../src/lib/bom';
async function fixture() {
  const db = await openDatabase();
  const c = db.put({
    ...newComponent(),
    name: 'RP2040',
    mpn: 'RP2040',
    stock: { mode: 'exact', count: 12, lowAt: 5, level: 'Unknown' },
  });
  const p = {
    id: crypto.randomUUID(),
    kind: 'project',
    name: 'Controller',
    sourceName: 'test.csv',
    rows: [
      {
        id: 'row',
        rowNumber: 2,
        references: 'U1',
        value: 'MCU',
        mpn: 'RP2040',
        quantity: '1',
        skip: false,
        componentId: c.id,
      },
    ],
  };
  return { db, c, p };
}
describe('BOM stock transactions', () => {
  it('deducts once, persists project and receipt, and includes them in vault merges', async () => {
    const { db, c, p } = await fixture();
    const other = await openDatabase(db.export());
    const plan = reviewBom(p, [c], 3);
    const result = applyBomBuild(db, p, plan, 'build-1');
    expect(db.records('component')[0].stock.count).toBe(9);
    expect(result.receipt.lines[0]).toMatchObject({
      quantity: 3,
      beforeStock: { count: 12 },
      afterStock: { count: 9 },
    });
    expect(() => applyBomBuild(db, result.project, plan, 'build-1')).toThrow('already applied');
    expect(db.records('component')[0].stock.count).toBe(9);
    const reopened = await openDatabase(db.export());
    expect(reopened.records('project')).toHaveLength(1);
    expect(reopened.records('build')).toHaveLength(1);
    const merge = mergePlan(other.records(), reopened.records());
    expect(merge.conflicts).toEqual([]);
    expect(merge.updates.map((r) => r.kind).sort()).toEqual(['build', 'component', 'project']);
    merge.updates.forEach((r) => other.put(r, true));
    expect(other.records('component')[0].stock.count).toBe(9);
    expect(mergePlan(other.records(), reopened.records()).updates).toEqual([]);
    [db, other, reopened].forEach((d) => d.close());
  });
  it('rejects a preview after stock or the saved project changes', async () => {
    const { db, c, p } = await fixture();
    const plan = reviewBom(p, [c], 1);
    db.put({ ...c, stock: { ...c.stock, count: 11 } });
    expect(() => applyBomBuild(db, p, plan, 'build-1')).toThrow('changed since preview');
    db.put(p);
    expect(() => applyBomBuild(db, p, plan, 'build-2')).toThrow('project changed');
    expect(db.records('build')).toHaveLength(0);
    db.close();
  });
  it('rolls back stock and project together if receipt storage fails', async () => {
    const { db, c, p } = await fixture();
    const original = db.put;
    db.put = (r, ...args) => {
      if (r.kind === 'build') throw new Error('Receipt write failed');
      return original(r, ...args);
    };
    expect(() => applyBomBuild(db, p, reviewBom(p, [c], 1), 'build-1')).toThrow(
      'Receipt write failed',
    );
    expect(db.records('component')[0].stock.count).toBe(12);
    expect(db.records('project')).toHaveLength(0);
    expect(db.records('build')).toHaveLength(0);
    db.close();
  });
  it('leaves every component untouched when any BOM line has a shortage', async () => {
    const { db, c, p } = await fixture();
    const other = db.put({
      ...newComponent(),
      name: 'Other',
      mpn: 'Other',
      stock: { mode: 'exact', count: 0, lowAt: 5, level: 'Unknown' },
    });
    p.rows.push({
      ...p.rows[0],
      id: 'row2',
      rowNumber: 3,
      references: 'U2',
      mpn: 'Other',
      componentId: other.id,
    });
    expect(() => applyBomBuild(db, p, reviewBom(p, [c, other], 1), 'build-1')).toThrow(
      'Resolve all',
    );
    expect(db.records('component').map((r) => r.stock.count)).toEqual([12, 0]);
    expect(db.records('build')).toHaveLength(0);
    db.close();
  });
});
