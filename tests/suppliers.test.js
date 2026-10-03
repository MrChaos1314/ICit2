import { describe, it, expect, beforeAll } from 'vitest';
import { JSDOM } from 'jsdom';
import { parseSupplierHTML, supplierFor, kicadResources } from '../src/lib/suppliers';
beforeAll(() => {
  global.DOMParser = new JSDOM().window.DOMParser;
});
describe('supplier extraction', () => {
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
