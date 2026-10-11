import { beforeAll, describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import * as XLSX from 'xlsx';
import { newComponent } from '../src/lib/model';
import {
  readBom,
  mapBomRows,
  createBomMatcher,
  candidateFor,
  referenceList,
  reviewBom,
} from '../src/lib/bom';

beforeAll(() => {
  global.DOMParser = new JSDOM().window.DOMParser;
});
const bytes = (text) => new TextEncoder().encode(text);
const part = (changes = {}) => ({
  ...newComponent(),
  name: 'RP2040',
  mpn: 'RP2040',
  package: 'QFN-56',
  revision: 'rev-1',
  stock: { mode: 'exact', count: 12, level: 'Unknown', lowAt: 5 },
  ...changes,
});
const parse = (csv) => {
  const wb = readBom(bytes(csv), 'bom.csv');
  return mapBomRows(wb.rows, wb.mapping);
};
const project = (rows) => ({ id: 'project', kind: 'project', name: 'Test board', rows });
const matched = (c, quantity = '1', extras = {}) => ({
  id: crypto.randomUUID(),
  rowNumber: 2,
  references: 'U1',
  value: 'RP2040',
  mpn: 'RP2040',
  quantity,
  skip: false,
  dnp: false,
  componentId: c.id,
  approved: false,
  ...extras,
});

describe('BOM imports', () => {
  it('reads KiCad CSV, grouped references, DNP flags, and LCSC numbers', () => {
    const rows = parse(
      'Reference,Value,Footprint,Qty,MPN,LCSC,DNP\n"U1,U2",MCU,QFN-56,2,RP2040,C2040,\nU3,Timer,SOIC-8,1,NE555,C123,1',
    );
    expect(rows[0]).toMatchObject({
      quantity: '2',
      references: 'U1,U2',
      mpn: 'RP2040',
      supplier: 'LCSC',
      supplierPart: 'C2040',
      skip: false,
    });
    expect(rows[1]).toMatchObject({ skip: true, dnp: true });
  });
  it('detects Altium Excel headers after a title, another sheet, and not-fitted parts', () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Notes']]), 'Cover');
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['Assembly report'],
        ['Designator', 'Comment', 'Manufacturer Part Number 1', 'Quantity', 'Fitted'],
        ['R1-R3', '10k', 'RC0603', 3, 'Yes'],
        ['R4', '10k', 'RC0603', 1, 'Not Fitted'],
      ]),
      'BOM',
    );
    const result = readBom(
      XLSX.write(wb, { type: 'array', bookType: 'xlsx' }),
      'altium.xlsx',
      'BOM',
    );
    expect(result.headerRow).toBe(1);
    const rows = mapBomRows(result.rows, result.mapping);
    expect(rows[0]).toMatchObject({
      references: 'R1-R3',
      value: '10k',
      mpn: 'RC0603',
      quantity: '3',
      skip: false,
    });
    expect(rows[1].skip).toBe(true);
  });
  it('counts designators only if quantity is unmapped; blank mapped quantities remain errors', () => {
    expect(parse('Reference,Value\n"R1-R3 R5",10k')[0].quantity).toBe('4');
    expect(parse('Reference,Value,Quantity\nR1,10k,')[0].quantity).toBe('');
    expect(referenceList('C1..C3;C9')).toEqual(['C1', 'C2', 'C3', 'C9']);
    expect(() => referenceList('R1-C3')).toThrow('Invalid');
    expect(() => referenceList('R9007199254740992-R9007199254740993')).toThrow('Invalid');
  });
  it('reads KiCad XML fields and exclusion properties without executing external entities', () => {
    const result = readBom(
      bytes(
        '<export><components><comp ref="U1"><value>RP2040</value><footprint>QFN-56</footprint><fields><field name="MPN">RP2040</field></fields></comp><comp ref="U2"><value>NE555</value><property name="dnp"/></comp><comp ref="J1"><value>Header</value><property name="exclude_from_bom"/></comp></components></export>',
      ),
      'netlist.xml',
    );
    const rows = mapBomRows(result.rows, result.mapping);
    expect(rows[0]).toMatchObject({ mpn: 'RP2040', quantity: '1', references: 'U1' });
    expect(rows.map((r) => r.skip)).toEqual([false, true, true]);
    expect(() =>
      readBom(
        bytes('<!DOCTYPE export [<!ENTITY x SYSTEM "file:///etc/passwd">]><export/>'),
        'bad.xml',
      ),
    ).toThrow('entities');
    expect(() => readBom(bytes('<notkicad/>'), 'bad.xml')).toThrow('KiCad');
  });
});
describe('BOM matching and review', () => {
  it('preselects unique exact numbers, requires a choice for duplicate bins or conflicting identifiers', () => {
    const c = part(),
      other = part({ name: 'Second bin' });
    expect(createBomMatcher([c]).select({ mpn: 'rp2040' })).toBe(c.id);
    expect(createBomMatcher([c, other]).select({ mpn: 'RP2040' })).toBe('');
    const bySku = part({
      name: 'Different IC',
      mpn: 'OTHER',
      supplier: 'LCSC',
      supplierPart: 'C123',
    });
    const matcher = createBomMatcher([c, bySku]);
    expect(
      matcher.candidates({ mpn: 'RP2040', supplier: 'LCSC', supplierPart: 'C123' }),
    ).toHaveLength(2);
    expect(matcher.select({ mpn: 'RP2040', supplier: 'LCSC', supplierPart: 'C123' })).toBe('');
  });
  it('offers fuzzy names and values without treating them as verified equivalents', () => {
    const c = part({ name: 'NE555 timer', mpn: 'NE555' }),
      matcher = createBomMatcher([c]);
    const row = { value: 'NE555 timre' };
    expect(matcher.candidates(row)[0].component.id).toBe(c.id);
    expect(matcher.select(row)).toBe('');
    expect(candidateFor(row, c).warnings.join()).toContain('ratings, package, and pinout');
  });
  it('flags footprint, manufacturer, SKU, and MPN conflicts before consumption', () => {
    const c = part({ manufacturer: 'Raspberry Pi' });
    const row = matched(c, '1', {
      mpn: 'DIFFERENT',
      manufacturer: 'Other',
      supplierPart: 'C123',
      package: 'SOIC-8',
    });
    const plan = reviewBom(project([row]), [c], 1);
    expect(plan.errors.join()).toContain('Confirm this match');
    expect(plan.warnings.join()).toContain('MPN differs');
    expect(plan.warnings.join()).toContain('package mismatch');
    expect(plan.warnings.join()).toContain('Manufacturer differs');
    expect(reviewBom(project([{ ...row, approved: true }]), [c], 1).errors).toEqual([]);
  });
  it('aggregates repeated parts before checking stock, multiplies builds and skips DNP', () => {
    const c = part(),
      rows = [
        matched(c, '2', { references: 'U1,U2' }),
        matched(c, '1', { rowNumber: 3, references: 'U3' }),
        matched(c, '999', { rowNumber: 4, references: 'U4', skip: true, dnp: true }),
      ];
    const plan = reviewBom(project(rows), [c], 2);
    expect(plan.errors).toEqual([]);
    expect(plan.deductions).toHaveLength(1);
    expect(plan.deductions[0]).toMatchObject({ quantity: 6, afterStock: { count: 6 } });
    expect(plan.skippedRows).toHaveLength(1);
    expect(reviewBom(project(rows), [c], 5).errors.join()).toContain('need 15, have 12');
  });
  it('blocks missing components, invalid quantities, duplicate designators, and all-excluded builds', () => {
    const c = part();
    for (const quantity of ['', '0', '-1', '1.5', '1e2', '9007199254740993'])
      expect(reviewBom(project([matched(c, quantity)]), [c], 1).errors.length).toBeGreaterThan(0);
    expect(reviewBom(project([matched(c)]), [c], 0).errors.join()).toContain('Build quantity');
    expect(reviewBom(project([matched(c)]), [], 1).errors.join()).toContain('Choose an inventory');
    expect(reviewBom(project([matched(c), matched(c)]), [c], 1).errors.join()).toContain(
      'repeated',
    );
    expect(reviewBom(project([matched(c, '1', { skip: true })]), [c], 1).errors.join()).toContain(
      'Include at least one',
    );
  });
  it('requires approval for quantity/designator discrepancies and explicitly re-included DNP parts', () => {
    const c = part(),
      row = matched(c, '3', { dnp: true });
    const review = reviewBom(project([row]), [c], 1);
    expect(review.warnings.join()).toContain('production multiplier');
    expect(review.warnings.join()).toContain('DNP');
    expect(review.errors.join()).toContain('Confirm');
  });
  it('never invents counts from approximate stock and accepts a verified recount', () => {
    const c = part({ stock: { mode: 'level', level: 'A few', count: 0, lowAt: 2 } }),
      p = project([matched(c, '2', { references: 'U1,U2' })]);
    expect(reviewBom(p, [c], 1).errors.join()).toContain('approximate');
    expect(reviewBom(p, [c], 1, { [c.id]: { mode: 'count', count: '1' } }).errors.join()).toContain(
      'insufficient',
    );
    const plan = reviewBom(p, [c], 1, { [c.id]: { mode: 'count', count: '4' } });
    expect(plan.errors).toEqual([]);
    expect(plan.deductions[0].afterStock).toMatchObject({ mode: 'exact', count: 2 });
    expect(plan.warnings.join()).toContain('Recounted');
  });
  it('permits manually selected remaining levels only after physically verifying enough stock', () => {
    const c = part({ stock: { mode: 'level', level: 'Medium', count: 0, lowAt: 2 } }),
      p = project([matched(c)]);
    const a = { [c.id]: { mode: 'level', level: 'Low', checked: false } };
    expect(reviewBom(p, [c], 1, a).errors.join()).toContain('Verify');
    a[c.id].checked = true;
    expect(reviewBom(p, [c], 1, a).errors).toEqual([]);
    expect(reviewBom(p, [c], 1, a).deductions[0].afterStock).toMatchObject({
      mode: 'level',
      level: 'Low',
      count: 0,
    });
    expect(
      reviewBom(p, [{ ...c, stock: { ...c.stock, level: 'Empty' } }], 1, a).errors.join(),
    ).toContain('Empty');
  });
});
