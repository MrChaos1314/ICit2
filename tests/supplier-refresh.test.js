import { beforeAll, describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { newComponent } from '../src/lib/model';
import { parseSupplierHTML } from '../src/lib/suppliers';
import { parseSupplierQuantity, supplierStockLabel } from '../src/lib/supplier-stock';
import {
  cachedSupplier,
  fetchSupplierSnapshot,
  readRefreshPreferences,
  refreshSupplierRecords,
  supplierTarget,
} from '../src/lib/supplier-refresh';
import { exportWorkbook } from '../src/lib/importers';
import { preserveRefreshedCategory } from '../src/lib/categories';

beforeAll(() => {
  global.DOMParser = new JSDOM().window.DOMParser;
});
const part = () => ({
  ...newComponent(),
  name: 'My MCU',
  mpn: 'TEST-MCU',
  supplier: 'LCSC',
  supplierPart: 'C111',
  stock: { mode: 'exact', count: 5, level: 'Unknown', lowAt: 2 },
});
const page = (offers, extras = {}) =>
  `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Fetched MCU', mpn: 'TEST-MCU', sku: 'C111', category: 'Microcontrollers', offers, ...extras })}</script>`;
const parse = (html) =>
  parseSupplierHTML(html, 'https://www.lcsc.com/product-detail/C111.html').component;
const response = async (url) =>
  parseSupplierHTML(
    page({
      availability: 'https://schema.org/InStock',
      inventoryLevel: { '@type': 'QuantitativeValue', value: 2500 },
    }),
    url,
  );

describe('supplier inventory extraction', () => {
  it('keeps supplier quantities separate from owned stock and supports structured quantities', () => {
    const c = parse(
      page({ availability: 'https://schema.org/InStock', inventoryLevel: { value: 2500 } }),
    );
    expect(c.stock).toMatchObject({ mode: 'level', level: 'Unknown', count: 0 });
    expect(c.supplierData.LCSC).toMatchObject({
      availability: 'In stock',
      quantity: 2500,
      error: '',
    });
    expect(c.supplierData.LCSC.checkedAt).toBeTruthy();
    expect(c.supplierData.LCSC.product.category).toBe('Microcontrollers');
  });
  it('distinguishes reported zero stock from unreported amounts and backorders', () => {
    expect(
      parse(page({ availability: 'https://schema.org/OutOfStock', inventoryLevel: 0 })).supplierData
        .LCSC,
    ).toMatchObject({ availability: 'Out of stock', quantity: 0 });
    const c = parse(page({ availability: 'https://schema.org/BackOrder' }));
    expect(c.supplierData.LCSC).toMatchObject({ availability: 'Backorder', quantity: null });
    expect(supplierStockLabel(c.supplierData.LCSC)).toContain('quantity not reported');
    expect(
      parse(page({ price: 123.45, eligibleQuantity: { value: 100 } })).supplierData.LCSC,
    ).toMatchObject({ availability: 'Unknown', quantity: null });
  });
  it('reads explicit stock tables or product microdata without interpreting price breaks as inventory', () => {
    const html =
      '<h1>MCU</h1><table><tr><td>Quantity Available</td><td>1,250 pcs</td></tr><tr><td>Minimum order quantity</td><td>3000</td></tr></table>';
    expect(parse(html).supplierData.LCSC).toMatchObject({
      availability: 'In stock',
      quantity: 1250,
    });
    const micro =
      '<div itemscope itemtype="https://schema.org/Product"><h1>MCU</h1><link itemprop="availability" href="https://schema.org/LimitedAvailability"><meta itemprop="inventoryLevel" content="15"></div>';
    expect(parse(micro).supplierData.LCSC).toMatchObject({
      availability: 'Limited availability',
      quantity: 15,
    });
  });
  it('does not sum differing offers or invent precise numbers from ranges', () => {
    const c = parse(
      page([
        { inventoryLevel: 100, availability: 'https://schema.org/InStock' },
        { inventoryLevel: 200, availability: 'https://schema.org/InStock' },
      ]),
    );
    expect(c.supplierData.LCSC.quantity).toBeNull();
    expect(c.supplierData.LCSC.notes.join()).toContain('not combined');
    for (const value of [
      '10+',
      '1.5K',
      '20-30',
      '12.5',
      '1.234',
      '-1',
      '',
      null,
      { minValue: 2, maxValue: 3 },
    ])
      expect(parseSupplierQuantity(value)).toBeNull();
    expect(parseSupplierQuantity('2 345 units')).toBe(2345);
  });
});
describe('manual refresh and preferences', () => {
  it('fills categories on refresh and updates supplier categories without additional fetches', async () => {
    let current = { ...part(), category: 'Other' },
      calls = 0,
      category = 'Embedded/Microcontrollers';
    const refresh = () =>
      refreshSupplierRecords({
        records: [current],
        provider: 'per-part',
        signal: new AbortController().signal,
        getCurrent: () => current,
        save: async (c) => {
          current = c;
        },
        fetchProduct: async (url) => {
          calls++;
          return parseSupplierHTML(page({ inventoryLevel: 3 }, { category }), url);
        },
      });
    await refresh();
    expect(current.category).toBe('Microcontrollers');
    expect(current.categoryOrigin).toEqual({
      mode: 'supplier',
      provider: 'LCSC',
      category: 'Microcontrollers',
    });
    expect(current.attributes.find((a) => a.name === 'Supplier category').value).toBe(category);
    category = 'Integrated circuits/Memory';
    await refresh();
    expect(current.category).toBe('Integrated circuits');
    category = 'Unmapped taxonomy';
    await refresh();
    expect(current.category).toBe('Integrated circuits');
    expect(calls).toBe(3);
  });
  it('preserves a category chosen while a fetch is in progress, including manual Other', async () => {
    let current = part();
    await refreshSupplierRecords({
      records: [current],
      provider: 'per-part',
      signal: new AbortController().signal,
      getCurrent: () => current,
      save: async (c) => {
        current = c;
      },
      fetchProduct: async (url) => {
        current = { ...current, category: 'Other', categoryOrigin: { mode: 'manual' } };
        return response(url);
      },
    });
    expect(current.category).toBe('Other');
    expect(current.attributes.find((a) => a.name === 'Supplier category').value).toBe(
      'Microcontrollers',
    );
  });
  it('keeps a refreshed category when an older editor saves, while preserving deliberate edits', () => {
    const original = { ...part(), category: 'Other' };
    const current = {
      ...original,
      category: 'Microcontrollers',
      categoryOrigin: { mode: 'supplier', provider: 'LCSC', category: 'Microcontrollers' },
      attributes: [{ name: 'Supplier category', value: 'Embedded/Microcontrollers' }],
    };
    expect(
      preserveRefreshedCategory({ ...original, notes: 'My note' }, original, current),
    ).toMatchObject({
      category: 'Microcontrollers',
      notes: 'My note',
      attributes: current.attributes,
    });
    expect(
      preserveRefreshedCategory(
        { ...original, category: 'Diodes', categoryOrigin: { mode: 'manual' } },
        original,
        current,
      ).category,
    ).toBe('Diodes');
    expect(
      preserveRefreshedCategory(
        { ...original, categoryOrigin: { mode: 'manual' } },
        original,
        current,
      ).category,
    ).toBe('Other');
  });
  it('defaults to no startup requests, accepts only explicit opt-in, and recovers malformed preferences', () => {
    for (const value of [null, 'bad', 'null', '{"onOpen":"true"}'])
      expect(readRefreshPreferences({ getItem: () => value }).onOpen).toBe(false);
    expect(
      readRefreshPreferences({ getItem: () => ' {"onOpen":true,"provider":"Mouser"}' }),
    ).toEqual({ onOpen: true, provider: 'Mouser' });
    expect(readRefreshPreferences({ getItem: () => ' {"provider":"untrusted"}' }).provider).toBe(
      'per-part',
    );
  });
  it('uses only the selected provider, verifies cross-provider MPNs, and never reuses LCSC SKUs for another provider', async () => {
    const c = part();
    expect(supplierTarget(c, 'DigiKey').error).toContain('DigiKey product link');
    c.links.push({
      id: 'url',
      kind: 'Product',
      url: 'https://www.digikey.com/en/products/detail/test/MCU/123',
    });
    const target = supplierTarget(c, 'DigiKey');
    const fetched = await fetchSupplierSnapshot(c, target, {
      fetchProduct: async (url) =>
        parseSupplierHTML(page({ inventoryLevel: 42 }, { sku: 'DK-MCU-ND' }), url),
    });
    expect(fetched.quantity).toBe(42);
    expect(fetched.provider).toBe('DigiKey');
    await expect(
      fetchSupplierSnapshot(c, target, {
        fetchProduct: async (url) =>
          parseSupplierHTML(page({}, { mpn: 'WRONG', sku: 'DK-MCU-ND' }), url),
      }),
    ).rejects.toThrow('does not match');
    expect(supplierTarget({ ...c, supplierPart: 'C999' }, 'LCSC').url).toContain('C999.html');
  });
  it('refreshes cached data while preserving concurrent stock edits, curated fields, and links', async () => {
    let current = part();
    current.categoryOrigin = { mode: 'manual' };
    const original = structuredClone(current);
    const result = await refreshSupplierRecords({
      records: [original],
      provider: 'per-part',
      signal: new AbortController().signal,
      getCurrent: () => current,
      save: async (c) => {
        current = c;
      },
      fetchProduct: async (url) => {
        current = { ...current, name: 'Custom name', stock: { ...current.stock, count: 4 } };
        return response(url);
      },
    });
    expect(result).toMatchObject({ updated: 1, failed: 0, skipped: 0 });
    expect(current).toMatchObject({
      name: 'Custom name',
      stock: { count: 4 },
      category: 'Integrated circuits',
    });
    expect(cachedSupplier(current).quantity).toBe(2500);
    expect(exportWorkbook([current], 'csv')).toContain('LCSC Available Quantity');
    expect(exportWorkbook([current], 'csv')).toContain('2500');
  });
  it('retains old results on failure, marks failed attempts, and hides data after source identity changes', async () => {
    let current = part();
    current.supplierData = {
      LCSC: await fetchSupplierSnapshot(current, supplierTarget(current), {
        fetchProduct: response,
      }),
    };
    const oldTime = current.supplierData.LCSC.checkedAt;
    const result = await refreshSupplierRecords({
      records: [current],
      provider: 'per-part',
      signal: new AbortController().signal,
      getCurrent: () => current,
      save: async (c) => {
        current = c;
      },
      fetchProduct: async () => {
        throw new Error('HTTP 403');
      },
    });
    expect(result.failed).toBe(1);
    expect(cachedSupplier(current)).toMatchObject({
      quantity: 2500,
      checkedAt: oldTime,
      error: 'HTTP 403',
    });
    expect(cachedSupplier({ ...current, supplierPart: 'C999' })).toBeNull();
  });
  it('skips deleted/changed identities, stops requests after cancellation, and never saves late responses', async () => {
    const original = part();
    let saves = 0,
      calls = 0,
      current = { ...original, supplierPart: 'C999' };
    const opts = {
      records: [original],
      provider: 'per-part',
      signal: new AbortController().signal,
      getCurrent: () => current,
      save: async () => {
        saves++;
      },
      fetchProduct: response,
    };
    expect((await refreshSupplierRecords(opts)).skipped).toBe(1);
    current = null;
    expect((await refreshSupplierRecords(opts)).skipped).toBe(1);
    const controller = new AbortController();
    current = original;
    const result = await refreshSupplierRecords({
      ...opts,
      records: [original, part()],
      signal: controller.signal,
      fetchProduct: async (url) => {
        calls++;
        controller.abort();
        return response(url);
      },
    });
    expect(result.cancelled).toBe(true);
    expect(calls).toBe(1);
    expect(saves).toBe(0);
  });
});
