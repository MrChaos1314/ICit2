import { describe, it, expect, beforeAll } from 'vitest';
import { JSDOM } from 'jsdom';
import {
  parseSupplierHTML,
  supplierFor,
  kicadResources,
  fetchCategoryFor,
} from '../src/lib/suppliers';
import { newComponent } from '../src/lib/model';
import { inferCategory } from '../src/lib/categories';
beforeAll(() => {
  global.DOMParser = new JSDOM().window.DOMParser;
});
describe('supplier extraction', () => {
  it('fetches a category for a CSV row by verified part number without modifying owned stock', async () => {
    const c = {
      ...newComponent(),
      name: 'MCU',
      mpn: 'TEST',
      supplier: 'LCSC',
      supplierPart: 'C123',
      stock: { mode: 'exact', count: 10, level: 'Unknown', lowAt: 5 },
    };
    let requested;
    const fetcher = async (url) => {
      requested = url;
      return parseSupplierHTML(
        '<script type="application/ld+json">{"@type":"Product","name":"TEST","mpn":"TEST","sku":"C123","category":"Microcontrollers"}</script>',
        url,
      );
    };
    const result = await fetchCategoryFor(c, fetcher);
    expect(requested).toBe('https://www.lcsc.com/product-detail/C123.html');
    expect(result.category).toBe('Microcontrollers');
    expect(c.stock.count).toBe(10);
    await expect(fetchCategoryFor({ ...c, mpn: 'OTHER' }, fetcher)).rejects.toThrow(
      'could not be verified',
    );
    await expect(fetchCategoryFor({ ...c, supplier: 'Mouser' }, fetcher)).rejects.toThrow(
      'product URL',
    );
  });
  it.each([
    'https://www.lcsc.com/product-detail/C123.html',
    'https://www.mouser.de/ProductDetail/test',
    'https://www.digikey.com/en/products/detail/test',
  ])('extracts structured fields and files from %s', (url) => {
    const result = parseSupplierHTML(
      `<script type="application/ld+json">{"@type":"Product","name":"Test MCU","mpn":"STM32TEST","sku":"C123","brand":{"name":"ST"},"image":"/image.png","additionalProperty":[{"name":"Supply voltage","value":"3.3 V"}],"offers":{"inventoryLevel":9999}}</script><table><tr><td>Package / Case</td><td>LQFP-48</td></tr></table><a href="https://example.com/test.pdf">Datasheet</a><a href="javascript:alert(1)">Datasheet</a>`,
      url,
    );
    expect(result.component.mpn).toBe('STM32TEST');
    expect(result.component.package).toBe('LQFP-48');
    expect(result.component.stock.level).toBe('Unknown');
    expect(result.component.stock.count).toBe(0);
    expect(result.component.links.some((l) => l.kind === 'Datasheet')).toBe(true);
    expect(result.component.links.some((l) => l.url.startsWith('javascript:'))).toBe(false);
    expect(result.component.attributes[0].help).toContain('voltage');
  });
  it('rejects bot checks and lookalike supplier domains', () => {
    expect(supplierFor('https://lcsc.com.evil.test/product')).toBe('');
    expect(() =>
      parseSupplierHTML('<title>Just a moment...</title>', 'https://www.lcsc.com/product'),
    ).toThrow('verification page');
  });
  it('maps structured supplier categories and retains their full editable taxonomy', () => {
    const r = parseSupplierHTML(
      '<script type="application/ld+json">{"@type":"Product","name":"MCU","mpn":"ABC","category":["Integrated Circuits (ICs)",{"name":"Embedded - Microcontrollers"}]}</script>',
      'https://www.digikey.com/en/products/detail/example',
    );
    expect(r.component.category).toBe('Microcontrollers');
    expect(r.component.attributes.find((a) => a.name === 'Supplier category').value).toBe(
      'Integrated Circuits (ICs) > Embedded - Microcontrollers',
    );
    expect(r.warnings.join()).toContain('Suggested category');
  });
  it('reads LCSC category tables with nested links and prioritizes them over navigation', () => {
    const r = parseSupplierHTML(
      '<h1>Example capacitor</h1><nav class="breadcrumb"><a>Home</a><a>Resistors</a></nav><table><tr><td>Category:</td><td><a>Capacitors</a><a>Multilayer Ceramic Capacitors MLCC - SMD/SMT</a></td></tr></table>',
      'https://www.lcsc.com/product-detail/C123.html',
    );
    expect(r.component.category).toBe('Capacitors');
    expect(r.component.attributes.find((a) => a.name === 'Supplier category').value).toContain(
      'Capacitors > Multilayer',
    );
  });
  it('uses ordered JSON-LD breadcrumbs when a direct category is absent', () => {
    const r = parseSupplierHTML(
      '<script type="application/ld+json">{"@graph":[{"@type":"Product","name":"MOS123","mpn":"MOS123"},{"@type":"BreadcrumbList","itemListElement":[{"position":4,"item":{"name":"MOS123"}},{"position":1,"name":"Home"},{"position":3,"item":{"name":"MOSFETs"}},{"position":2,"item":{"name":"Semiconductors"}}]}]}</script>',
      'https://www.mouser.com/ProductDetail/test',
    );
    expect(r.component.category).toBe('Transistors');
    expect(r.component.attributes.find((a) => a.name === 'Supplier category').value).toBe(
      'Semiconductors > MOSFETs',
    );
  });
  it('uses accessible HTML breadcrumbs and preserves unknown categories without guessing an IC', () => {
    const r = parseSupplierHTML(
      '<h1>Header</h1><nav aria-label="Breadcrumb"><a>Home</a><a>Connectors</a><a>Pin Headers</a></nav>',
      'https://www.mouser.de/ProductDetail/test',
    );
    expect(r.component.category).toBe('Connectors');
    const unknown = parseSupplierHTML(
      '<h1>Part</h1><dl><dt>Category</dt><dd>Enclosures & Accessories</dd></dl>',
      'https://www.lcsc.com/product-detail/C123.html',
    );
    expect(unknown.component.category).toBe('Other');
    expect(unknown.component.attributes.find((a) => a.name === 'Supplier category').value).toBe(
      'Enclosures & Accessories',
    );
    expect(unknown.warnings.join()).toContain('no matching library category');
    const missing = parseSupplierHTML(
      '<h1>Part</h1>',
      'https://www.lcsc.com/product-detail/C123.html',
    );
    expect(missing.component.category).toBe('Other');
    expect(missing.warnings.join()).toContain('No supplier category');
  });
  it.each([
    ['Integrated Circuits (ICs) / Embedded / Microcontrollers', 'Microcontrollers'],
    ['Development Boards > MCU Evaluation Boards', 'Modules'],
    ['Semiconductors > MOSFET Gate Drivers', 'Integrated circuits'],
    ['Semiconductors > TVS Diodes', 'Diodes'],
    ['Inductors, Coils, Chokes', 'Inductors'],
    ['Clock & Timer ICs', 'Integrated circuits'],
    ['固定电阻', 'Resistors'],
  ])('normalizes %s to %s', (value, category) => expect(inferCategory(value)).toBe(category));
  it('constructs exact official KiCad file references', () => {
    const results = kicadResources({
      symbol: 'Device:R',
      footprint: 'Resistor_SMD:R_0603_1608Metric',
    });
    expect(results).toHaveLength(3);
    expect(results.find((x) => x.kind === 'Symbol').symbol).toBe('R');
    expect(results[0].url).toContain('Resistor_SMD.pretty/R_0603_1608Metric.kicad_mod');
    expect(kicadResources({ footprint: '../../etc:passwd' })).toEqual([]);
  });
});
