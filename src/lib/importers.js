import * as XLSX from 'xlsx';
import { newComponent, CATEGORIES, LEVELS, safeUrl } from './model';
import { inferCategory, supplierCategoryOrigin } from './categories';
import { PROVIDERS, cachedSupplier } from './supplier-refresh';
import { componentIdentities } from './duplicates';

export const IMPORT_FIELDS = {
  name: 'Name',
  mpn: 'Manufacturer part number',
  supplierPart: 'LCSC / supplier part number',
  manufacturer: 'Manufacturer',
  description: 'Description',
  package: 'Package',
  count: 'Owned quantity',
  level: 'Approximate stock level',
  category: 'Category',
  datasheet: 'Datasheet URL',
  url: 'Product URL',
};
const aliases = {
  name: ['name', 'component', 'componentname', 'productname', '商品名称'],
  mpn: [
    'mpn',
    'manufacturerpartnumber',
    'manufacturerpart',
    'mfrpart',
    'mfrpartnumber',
    'manufacturepartnumber',
    'manufacturernumber',
    'model',
    '型号',
    '商品型号',
  ],
  supplierPart: [
    'lcscpart',
    'lcscpartnumber',
    'lcsc',
    'lcscpn',
    'part',
    'partnumber',
    'supplierpartnumber',
    'supplierpart',
    'productnumber',
    '商品编号',
    '立创编号',
  ],
  manufacturer: ['manufacturer', 'manufacture', 'mfr', 'brand', '品牌', '制造商'],
  description: ['description', 'productdescription', '描述', '商品描述'],
  package: ['package', 'packaging', 'footprint', '封装'],
  count: [
    'quantity',
    'qty',
    'orderqty',
    'orderquantity',
    'purchasequantity',
    'purchasedquantity',
    '数量',
    '购买数量',
  ],
  level: ['stocklevel', 'approximatelevel', 'level'],
  category: ['category', 'classification', '类别', '分类'],
  datasheet: ['datasheet', 'datasheeturl', 'datasheetlink', '数据手册'],
  url: ['url', 'producturl', 'productlink', 'link', '商品链接'],
};
const normalize = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[\s_#.:/()\-]/g, '');
export function guessMapping(headers) {
  return Object.fromEntries(
    Object.entries(aliases).map(([field, options]) => [
      field,
      headers.find((h) => options.includes(normalize(h))) || '',
    ]),
  );
}
export function readWorkbook(bytes, sheetName, headerRow, detectMapping = guessMapping) {
  const workbook = XLSX.read(bytes, {
    type: 'array',
    codepage: 65001,
    cellFormula: false,
    cellHTML: false,
  });
  const sheet = sheetName || workbook.SheetNames[0];
  if (!workbook.Sheets[sheet]) throw new Error('The selected worksheet does not exist.');
  const grid = XLSX.utils.sheet_to_json(workbook.Sheets[sheet], {
    header: 1,
    defval: '',
    raw: false,
    blankrows: false,
  });
  if (grid.length > 20001) throw new Error('Import at most 20,000 rows at a time.');
  let row = headerRow;
  if (row == null) {
    row = 0;
    let best = 0;
    grid.slice(0, 30).forEach((cells, i) => {
      const score = Object.values(detectMapping(cells)).filter(Boolean).length;
      if (score > best) {
        best = score;
        row = i;
      }
    });
  }
  const seen = new Set();
  const headers = (grid[row] || []).map((cell, i) => {
    let h = String(cell).trim() || `Column ${i + 1}`;
    if (seen.has(h)) h += ` (${i + 1})`;
    seen.add(h);
    return h;
  });
  const rows = grid
    .slice(row + 1)
    .filter((r) => r.some((v) => String(v).trim()))
    .map((cells, i) => ({
      rowNumber: row + i + 2,
      values: Object.fromEntries(headers.map((h, j) => [h, String(cells[j] ?? '').trim()])),
    }));
  return {
    sheets: workbook.SheetNames,
    sheet,
    headers,
    rows,
    headerRow: row,
    mapping: detectMapping(headers),
  };
}
export function mapImportRows(rows, mapping, supplier = 'LCSC') {
  return rows.map((row) => {
    const get = (field) => row.values[mapping[field]]?.trim() || '';
    const c = newComponent();
    Object.keys(IMPORT_FIELDS)
      .filter((k) => !['count', 'level', 'datasheet', 'url'].includes(k))
      .forEach((k) => {
        if (get(k)) c[k] = get(k);
      });
    c.name ||= c.mpn || c.supplierPart;
    if (!get('category')) c.category = 'Other';
    if (!CATEGORIES.includes(c.category)) {
      c.attributes.push({
        name: 'Supplier category',
        value: c.category,
        help: 'Original category from the spreadsheet. The library category is a suggestion.',
      });
      c.category = inferCategory(c.category);
      c.categoryOrigin = supplierCategoryOrigin(c.category, supplier);
    } else if (get('category')) c.categoryOrigin = { mode: 'manual' };
    c.supplier = supplier;
    let error = '';
    const quantity = get('count');
    if (quantity) {
      const value = Number(quantity.replace(/,/g, ''));
      if (!/^\d+(?:,\d{3})*$/.test(quantity) || !Number.isSafeInteger(value))
        error = `Invalid quantity “${quantity}”`;
      else c.stock = { ...c.stock, mode: 'exact', count: value };
    }
    if (!quantity && get('level')) {
      const level = LEVELS.find((l) => l.toLowerCase() === get('level').toLowerCase());
      if (level) c.stock.level = level;
      else error = `Invalid stock level “${get('level')}”`;
    }
    if (!c.name) error = 'No component name or part number';
    for (const [field, kind] of [
      ['url', 'Product'],
      ['datasheet', 'Datasheet'],
    ]) {
      if (get(field)) {
        if (safeUrl(get(field)))
          c.links.push({
            id: crypto.randomUUID(),
            kind,
            label: `${supplier} ${kind.toLowerCase()}`,
            url: get(field),
          });
        else error ||= `Invalid ${field} URL`;
      }
    }
    if (supplier === 'LCSC' && /^C\d+$/i.test(c.supplierPart) && !get('url'))
      c.links.push({
        id: crypto.randomUUID(),
        kind: 'Product',
        label: 'LCSC product',
        url: `https://www.lcsc.com/product-detail/${encodeURIComponent(c.supplierPart.toUpperCase())}.html`,
      });
    const mapped = new Set(Object.values(mapping));
    c.attributes.push(
      ...Object.entries(row.values)
        .filter(
          ([k, v]) =>
            !mapped.has(k) &&
            v &&
            !['location', 'storagelocation', 'storage', 'bin', 'drawer'].includes(normalize(k)),
        )
        .map(([name, value]) => ({ name, value, help: '' })),
    );
    return { ...row, component: c, error, selected: !error };
  });
}
const importKey = (kind, owner, part) =>
  JSON.stringify([kind, (owner || '').trim().toLowerCase(), part.trim().toLowerCase()]);

// For a purchase we need to distinguish no match, one record and ambiguity.
// Keep at most two distinct records per key, even for long runs of the same SKU.
export function importIndex(existing = []) {
  const buckets = new Map();
  const track = (key, c) => {
    const matches = buckets.get(key);
    if (!matches) buckets.set(key, [c]);
    else if (matches.length === 1 && matches[0].id !== c.id) matches.push(c);
  };
  function add(c) {
    for (const i of componentIdentities(c)) {
      if (i.supplierPart) track(importKey('sku', i.supplier, i.supplierPart), c);
    }
    if (c.mpn) track(importKey('mpn', c.manufacturer, c.mpn), c);
  }
  function matches(c) {
    const sku = c.supplierPart && buckets.get(importKey('sku', c.supplier, c.supplierPart));
    const mpn = c.mpn && buckets.get(importKey('mpn', c.manufacturer, c.mpn));
    if (!sku) return mpn || [];
    if (!mpn || sku.length > 1 || (mpn.length === 1 && sku[0].id === mpn[0].id)) return sku;
    return mpn.length > 1 ? mpn : [sku[0], mpn[0]];
  }
  existing.forEach(add);
  return { add, matches, has: (c) => matches(c).length > 0 };
}
export function duplicateOf(c, existing) {
  return importIndex(existing).matches(c)[0];
}
export function planImport(rows, existing, duplicateMode) {
  const staged = importIndex(existing);
  const result = new Map(),
    applied = [];
  for (const row of rows) {
    if (!row.selected || row.error) continue;
    const c = row.component;
    const [match, ambiguous] = staged.matches(c);
    if (match && duplicateMode === 'skip') continue;
    if (match && duplicateMode === 'add-stock') {
      if (ambiguous)
        throw new Error(
          `${c.name}: more than one existing record matches. Use Duplicate cleanup first, or keep this purchase as a separate record.`,
        );
      const duplicate = result.get(match.id) || match;
      if (duplicate.stock.mode !== 'exact' || c.stock.mode !== 'exact')
        throw new Error(
          `${c.name}: adding quantities requires exact counts on both records. Choose “Skip duplicates” or edit stock manually.`,
        );
      result.set(duplicate.id, {
        ...duplicate,
        stock: { ...duplicate.stock, count: duplicate.stock.count + c.stock.count },
      });
    } else {
      staged.add(c);
      result.set(c.id, c);
    }
    applied.push(row);
  }
  return { records: [...result.values()], applied };
}
export function prepareImport(rows, existing, duplicateMode) {
  return planImport(rows, existing, duplicateMode).records;
}
export function exportWorkbook(components, format = 'xlsx') {
  const safe = (v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
  const rows = components.map((c) =>
    Object.fromEntries(
      Object.entries({
        Name: c.name,
        'Manufacturer Part Number': c.mpn,
        Manufacturer: c.manufacturer,
        'Supplier Part Number': c.supplierPart,
        Supplier: c.supplier,
        Category: c.category,
        Package: c.package,
        Description: c.description,
        Quantity: c.stock.mode === 'exact' ? c.stock.count : '',
        'Stock Level': c.stock.mode === 'level' ? c.stock.level : '',
        'Count Confidence': c.countCheck?.confidence || 'unverified',
        'Last Physically Checked': c.countCheck?.date || '',
        'Recheck After Days': c.countCheck?.intervalDays ?? 90,
        Tags: c.tags.join(', '),
        Datasheet: c.links.find((l) => l.kind === 'Datasheet')?.url || '',
        URL: c.links.find((l) => l.kind === 'Product')?.url || '',
        Attributes: c.attributes.map((a) => `${a.name}: ${a.value}`).join('; '),
        Notes: c.notes,
        'KiCad Symbol': c.kicad?.symbol || '',
        'KiCad Footprint': c.kicad?.footprint || '',
        ...Object.fromEntries(
          PROVIDERS.flatMap((provider) => {
            const data = cachedSupplier(c, provider);
            return [
              [`${provider} Availability`, data?.availability || ''],
              [`${provider} Available Quantity`, data?.quantity ?? ''],
              [`${provider} Checked At`, data?.checkedAt || ''],
              [`${provider} Refresh Error`, data?.error || ''],
            ];
          }),
        ),
      }).map(([k, v]) => [k, safe(v)]),
    ),
  );
  const worksheet = XLSX.utils.json_to_sheet(rows);
  if (format === 'csv') return XLSX.utils.sheet_to_csv(worksheet);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, worksheet, 'Components');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
}
