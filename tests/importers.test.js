import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { readWorkbook, mapImportRows, prepareImport, exportWorkbook } from '../src/lib/importers';
import { newComponent } from '../src/lib/model';
describe('spreadsheet imports', () => {
  it('indexes a full 20,000-line order and matches it against the resulting inventory', () => {
    const rows = Array.from({ length: 20000 }, (_, i) => ({
      selected: true,
      component: {
        ...newComponent(),
        name: 'Resistor ' + i,
        mpn: 'R' + i,
        supplierPart: 'C' + i,
        supplier: 'LCSC',
      },
    }));
    const records = prepareImport(rows, [], 'skip');
    expect(records).toHaveLength(20000);
    expect(records.at(-1).supplierPart).toBe('C19999');
    expect(prepareImport(rows, records, 'skip')).toEqual([]);
  });
  it('ignores retired location columns without losing other imported attributes', () => {
    const wb = readWorkbook(
      new TextEncoder().encode('MPN,Quantity,Storage location,Voltage\nTEST,4,Drawer A,3.3 V'),
    );
    const [row] = mapImportRows(wb.rows, wb.mapping);
    expect(row.component.attributes).toEqual([{ name: 'Voltage', value: '3.3 V', help: '' }]);
    const csv = exportWorkbook([{ ...row.component, location: 'Legacy drawer' }], 'csv');
    expect(csv).not.toMatch(/location|Legacy drawer/i);
  });
  it('reads the supplied LCSC order-export layout as UTF-8, including euro and micro symbols', () => {
    const csv =
      'LCSC Part Number,Manufacture Part Number,Manufacturer,Customer NO.,Package,Description,RoHS,Quantity,Unit Price(€),Ext.Price(€),Estimated lead time (business days),Updated lead time,Date Code / Lot No.\nC123456,TEST-MCU,Example,,QFN-16,Test 10µA component,YES,10,1.00,10.00,,,\n';
    const wb = readWorkbook(new TextEncoder().encode(csv));
    const [row] = mapImportRows(wb.rows, wb.mapping);
    expect(wb.headers).toContain('Unit Price(€)');
    expect(row.error).toBe('');
    expect(row.component).toMatchObject({
      mpn: 'TEST-MCU',
      supplierPart: 'C123456',
      category: 'Other',
      description: 'Test 10µA component',
      stock: { mode: 'exact', count: 10 },
    });
    expect(row.component.attributes).toContainEqual({
      name: 'Unit Price(€)',
      value: '1.00',
      help: '',
    });
    expect(row.component.links[0].url).toBe('https://www.lcsc.com/product-detail/C123456.html');
  });
  it('maps a supplier taxonomy and retains the original spreadsheet category as an attribute', () => {
    const wb = readWorkbook(
      new TextEncoder().encode('MPN,Category,Quantity\nTEST,Embedded/Microcontrollers,4'),
    );
    const [row] = mapImportRows(wb.rows, wb.mapping);
    expect(row.component.category).toBe('Microcontrollers');
    expect(row.component.attributes.find((a) => a.name === 'Supplier category').value).toBe(
      'Embedded/Microcontrollers',
    );
  });
  const wbBytes = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['LCSC order export'],
        [
          'Manufacturer Part Number',
          'Manufacturer',
          'LCSC Part #',
          'Package',
          'Quantity',
          'Voltage',
        ],
        ['NE555', 'TI', 'C7593', 'SOIC-8', '0', '5 V'],
        ['RP2040', 'Raspberry Pi', 'C2040', 'QFN-56', '1,000', '3.3 V'],
        ['ESP32', 'Espressif', 'C1234', 'Module', '', '3.3 V'],
        ['Bad quantity', '', '', '', '-3', ''],
      ]),
      'Order',
    );
    return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  };
  it('detects LCSC headers after a title and maps quantities without inventing stock', () => {
    const wb = readWorkbook(wbBytes());
    expect(wb.headerRow).toBe(1);
    expect(wb.mapping.supplierPart).toBe('LCSC Part #');
    const rows = mapImportRows(wb.rows, wb.mapping);
    expect(rows[0].component.stock.count).toBe(0);
    expect(rows[0].component.stock.mode).toBe('exact');
    expect(rows[1].component.stock.count).toBe(1000);
    expect(rows[2].component.stock.mode).toBe('level');
    expect(rows[2].component.stock.level).toBe('Unknown');
    expect(rows[3].error).toContain('Invalid quantity');
    expect(rows[0].component.attributes).toEqual([{ name: 'Voltage', value: '5 V', help: '' }]);
  });
  it('detects duplicates within a batch and refuses to add approximate stock', () => {
    const wb = readWorkbook(wbBytes()),
      rows = mapImportRows(wb.rows, wb.mapping).slice(0, 1);
    expect(prepareImport([...rows, ...rows], [], 'skip')).toHaveLength(1);
    const existing = { ...rows[0].component, stock: { ...rows[0].component.stock, mode: 'level' } };
    expect(() => prepareImport(rows, [existing], 'add-stock')).toThrow('requires exact');
  });
  it('escapes CSV formulas and preserves approximate levels in exports', () => {
    const c = {
      ...newComponent(),
      name: '=HYPERLINK("bad")',
      stock: { mode: 'level', level: 'A few', count: 0, lowAt: 5 },
    };
    const csv = exportWorkbook([c], 'csv');
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain('A few');
    const workbook = readWorkbook(new TextEncoder().encode(csv));
    const imported = mapImportRows(workbook.rows, workbook.mapping);
    expect(imported[0].component.stock.mode).toBe('level');
    expect(imported[0].component.stock.level).toBe('A few');
  });
});
