import { describe, expect, it } from 'vitest';
import { createBomMatcher } from '../src/lib/bom';
import { newComponent } from '../src/lib/model';
import { compareInventories, compareProject } from '../src/lib/inventory-comparison';

const part = (changes = {}) => ({
  ...newComponent(),
  name: 'Controller',
  mpn: 'MCU-123',
  manufacturer: 'Example',
  package: 'QFN-32',
  stock: { mode: 'exact', count: 12, lowAt: 5, level: 'Unknown' },
  ...changes,
});
const line = (component, changes = {}) => ({
  id: crypto.randomUUID(),
  rowNumber: 2,
  references: 'U1',
  value: 'MCU',
  mpn: component.mpn,
  quantity: '1',
  componentId: component.id,
  approved: false,
  skip: false,
  ...changes,
});
const project = (...rows) => ({ name: 'Controller board', rows });
const compare = (a, b) => compareInventories([a], [b])[0];

describe('read-only inventory comparison', () => {
  it('matches independent IDs by normalized part numbers and leaves both inputs untouched', () => {
    const a = part(),
      b = part({ mpn: ' mcu-123 ', name: 'Shared MCU', stock: { mode: 'exact', count: 3 } });
    const before = structuredClone([a, b]);
    expect(compare(a, b)).toMatchObject({ status: 'match', current: a, component: b });
    expect([a, b]).toEqual(before);
  });
  it('does not equate names, values, packages or record IDs without identifiers', () => {
    const a = part({ mpn: '', name: '10 kΩ resistor' }),
      b = { ...a };
    expect(compare(a, b).status).toBe('unidentified');
    expect(compareInventories([a], [b]).at(-1).status).toBe('other');
  });
  it('requires supplier identity and supports alternate suppliers', () => {
    const a = part({ mpn: '', supplier: 'LCSC', supplierPart: 'C123' });
    expect(compare(a, part({ mpn: '', supplier: 'Other', supplierPart: 'C123' })).status).toBe(
      'missing',
    );
    expect(
      compare(
        a,
        part({ mpn: '', alternateSuppliers: [{ supplier: 'lcsc', supplierPart: ' c123 ' }] }),
      ).status,
    ).toBe('match');
  });
  it.each(['mpn', 'manufacturer', 'package'])('flags conflicting or missing %s', (field) => {
    const a = part({ supplier: 'LCSC', supplierPart: 'C123' });
    for (const value of ['OTHER', ''])
      expect(
        compare(a, { ...part(), supplier: 'LCSC', supplierPart: 'C123', [field]: value }).status,
      ).toBe('review');
  });
  it('checks package and footprint independently', () => {
    const a = part({ package: '0402', kicad: { footprint: 'Resistor_SMD:R_0402_1005Metric' } });
    expect(compare(a, part({ package: '0805', kicad: a.kicad })).status).toBe('review');
    expect(compare(a, part({ package: '0402', kicad: { footprint: 'Different' } })).status).toBe(
      'review',
    );
    const request = project(line(a, { package: a.kicad.footprint }));
    expect(compareProject(request, [a], [a], 1).canBuild.other).toBe(true);
  });
  it('flags duplicates on either side without pooling quantities', () => {
    expect(compareInventories([part()], [part(), part()])[0].status).toBe('review');
    const results = compareInventories([part(), part()], [part()]);
    expect(results.map((r) => r.status)).toEqual(['review', 'review']);
  });
  it('ignores deleted records and shows unmatched records from each side', () => {
    const rows = compareInventories(
      [part(), part({ deleted: true })],
      [part({ mpn: 'OTHER' }), part({ deleted: true })],
    );
    expect(rows.map((r) => r.status)).toEqual(['missing', 'other']);
  });
});

describe('project availability in separate inventories', () => {
  it('checks an explicit supplier and SKU even for exact MPNs, including alternate suppliers', () => {
    const sku = { supplier: 'LCSC', supplierPart: 'C123' };
    const a = part(sku);
    const b = part({ ...sku, supplierPart: 'C456' });
    const requested = line(a, sku);
    expect(compareProject(project(requested), [a], [b], 1).canBuild).toEqual({
      current: true,
      other: false,
    });
    expect(compareProject(project(line(a)), [a], [b], 1).canBuild.other).toBe(true);
    for (const c of [b, part({ ...sku, supplier: 'Other' }), part()]) {
      const result = compareProject(project({ ...requested, componentId: '' }), [c], [c], 1);
      expect(result.canBuild).toEqual({ current: false, other: false });
      expect(createBomMatcher([c]).select(requested)).toBe('');
    }
    const alternate = { ...b, alternateSuppliers: [{ supplier: ' lcsc ', supplierPart: 'c123' }] };
    expect(compareProject(project(requested), [a], [alternate], 1).canBuild.other).toBe(true);
    expect(createBomMatcher([alternate]).select({ ...requested, mpn: '' })).toBe(alternate.id);
    expect(
      compareProject(project({ ...requested, supplier: '' }), [a], [alternate], 1).canBuild.other,
    ).toBe(false);
  });
  it('aggregates repeated requirements before comparing stock for each inventory', () => {
    const a = part(),
      b = part({ stock: { mode: 'exact', count: 5 } });
    const p = project(
      line(a, { quantity: '2', references: 'U1,U2' }),
      line(a, { references: 'U3' }),
    );
    const before = structuredClone([p, a, b]);
    const result = compareProject(p, [a], [b], '2');
    expect(result.canBuild).toEqual({ current: true, other: false });
    expect(result.rows.map((r) => r.other)).toEqual(
      expect.arrayContaining([expect.objectContaining({ status: 'short', total: 6, shortage: 1 })]),
    );
    expect(result.rows[0].current.total).toBe(6);
    expect([p, a, b]).toEqual(before);
  });
  it('never converts approximate levels to counts; Empty means no stock', () => {
    const a = part();
    for (const level of ['Unknown', 'A few', 'Low', 'Medium', 'Plenty', 'Empty']) {
      const b = part({ stock: { mode: 'level', level, count: 9999 } });
      const result = compareProject(project(line(a)), [a], [b], 1);
      expect(result.rows[0].other.status).toBe(level === 'Empty' ? 'short' : 'count');
      expect(result.canBuild.other).toBe(false);
    }
  });
  it('enriches a locally selected value-only BOM without copying record IDs or approval', () => {
    const a = part(),
      b = part();
    const p = project(line(a, { mpn: '', approved: true }));
    expect(compareProject(p, [a], [b], 1).canBuild).toEqual({ current: true, other: true });
    const conflicted = compareProject(p, [a], [{ ...b, manufacturer: 'Different' }], 1);
    expect(conflicted.rows[0].other.status).toBe('review');
  });
  it('preserves explicit BOM identifiers and footprints over local selection', () => {
    const a = part({ kicad: { footprint: 'Local footprint' } }),
      b = part();
    const p = project(line(a, { mpn: 'DIFFERENT', approved: true }));
    expect(compareProject(p, [a], [b], 1).rows[0].other.status).toBe('missing');
    const footprint = project(line(a, { package: 'Requested footprint', approved: true }));
    expect(compareProject(footprint, [a], [b], 1).rows[0].other.status).toBe('review');
  });
  it('requires review for duplicate foreign matches and missing local selections', () => {
    const a = part(),
      b = part();
    expect(compareProject(project(line(a)), [a], [b, part()], 1).rows[0].other.status).toBe(
      'review',
    );
    expect(compareProject(project(line(a)), [], [b], 1).rows[0].current.status).toBe('review');
  });
  it('skips explicitly excluded lines and reviews included DNP rows', () => {
    const a = part(),
      p = project(line(a), line(a, { skip: true, dnp: true, quantity: '99999' }));
    expect(compareProject(p, [a], [part()], 1).canBuild.other).toBe(true);
    expect(compareProject(project(line(a, { dnp: true })), [a], [part()], 1).canBuild.other).toBe(
      false,
    );
    expect(compareProject(project(), [a], [], 1).canBuild.current).toBe(false);
  });
  it('blocks invalid quantities, build counts, reference conflicts and total overflow', () => {
    const a = part(),
      b = part();
    for (const boards of ['', '0', '-1', '1.5', 'Infinity', '9007199254740992'])
      expect(compareProject(project(line(a)), [a], [b], boards).canBuild.other).toBe(false);
    for (const changes of [
      { quantity: '0' },
      { quantity: '1.5' },
      { quantity: '9007199254740992' },
      { references: 'U1,U1', quantity: '2' },
      { references: 'bad' },
      { quantity: '2' },
    ])
      expect(compareProject(project(line(a, changes)), [a], [b], 1).canBuild.other).toBe(false);
    const huge = line(a, { quantity: String(Number.MAX_SAFE_INTEGER), references: '' });
    expect(
      compareProject(project(huge, line(a, { references: '' })), [a], [b], 1).canBuild.other,
    ).toBe(false);
  });
});
