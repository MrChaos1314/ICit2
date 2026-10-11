import { beforeAll, describe, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import { fileURLToPath } from 'node:url';
vi.mock('sql.js', async (importOriginal) => ({
  default: () =>
    importOriginal().then((actual) =>
      actual.default({
        locateFile: (name) =>
          fileURLToPath(new URL(`../node_modules/sql.js/dist/${name}`, import.meta.url)),
      }),
    ),
}));
import { openDatabase } from '../src/lib/database';
import { newComponent } from '../src/lib/model';
import { parseSupplierHTML } from '../src/lib/suppliers';
import { refreshSupplierRecords } from '../src/lib/supplier-refresh';
import {
  fetchSupplierImage,
  preserveRefreshedImages,
  imageFirst,
} from '../src/lib/supplier-images';
import { supplierWarning, resolveWarning, warningState } from '../src/lib/warnings';

beforeAll(() => {
  global.DOMParser = new JSDOM().window.DOMParser;
});
const png = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
    'base64',
  ),
);
const product = (image = '/part.png', mpn = 'TEST') =>
  `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Test', mpn, sku: 'C123', image, offers: { availability: 'https://schema.org/InStock', inventoryLevel: 99 } })}</script>`;
const url = 'https://www.lcsc.com/product-detail/C123.html';
const response = async () => parseSupplierHTML(product(), url);
const part = () => ({
  ...newComponent(),
  name: 'Test',
  mpn: 'TEST',
  supplier: 'LCSC',
  supplierPart: 'C123',
  attachmentIds: ['manual'],
  stock: { mode: 'exact', count: 5, lowAt: 1, level: 'Unknown' },
});
const download = async () => ({ data: png, mime: 'application/octet-stream' });
const snapshot = () => parseSupplierHTML(product(), url).component.supplierData.LCSC;

describe('supplier images', () => {
  it('ignores explicit missing-image placeholders and tries remaining metadata', () => {
    const html = product('https://static.lcsc.com/feassets/pc/images/product/no_goods_pic6.jpg');
    expect(parseSupplierHTML(html, url).component.links.some((l) => l.kind === 'Image')).toBe(
      false,
    );
    const fallback = parseSupplierHTML(
      html + '<meta property="og:image" content="/actual.png">',
      url,
    );
    expect(fallback.component.links.find((l) => l.kind === 'Image').url).toBe(
      'https://www.lcsc.com/actual.png',
    );
  });
  it.each([
    [{ contentUrl: '//cdn.example.com/part.png' }, '', 'https://cdn.example.com/part.png'],
    [[null, { url: '/part.png' }], '', 'https://www.lcsc.com/part.png'],
    [null, '<img itemprop="image" src="/micro.png">', 'https://www.lcsc.com/micro.png'],
    [null, '<meta property="og:image" content="/og.png">', 'https://www.lcsc.com/og.png'],
    [
      'javascript:alert(1)',
      '<meta name="twitter:image" content="/social.png">',
      'https://www.lcsc.com/social.png',
    ],
  ])(
    'extracts product images with structured and metadata fallbacks (%j)',
    (image, extra, expected) => {
      const c = parseSupplierHTML(product(image) + extra, url).component;
      expect(c.links.find((l) => l.kind === 'Image')?.url).toBe(expected);
    },
  );
  it('recognizes image bytes independently of headers and deduplicates by content', async () => {
    const first = await fetchSupplierImage(snapshot(), { download });
    const other = snapshot();
    other.product.links.find((l) => l.kind === 'Image').url += '?v=2';
    const second = await fetchSupplierImage(other, { download });
    expect(first.files[0]).toMatchObject({ kind: 'Image', mime: 'image/png', data: png });
    expect(first.image.attachmentId).toBe(second.image.attachmentId);
    expect(imageFirst({ id: 'manual' }, first.files[0])).toBeLessThan(0);
  });
  it('reports inaccessible, oversized, and non-image downloads without failing product metadata', async () => {
    for (const downloader of [
      async () => {
        throw new Error('HTTP 403');
      },
      async () => ({
        data: new TextEncoder().encode('<html>Access denied</html>'),
        mime: 'image/png',
      }),
      async () => ({ data: new Uint8Array(20 * 1024 * 1024 + 1) }),
    ]) {
      const result = await fetchSupplierImage(snapshot(), { download: downloader });
      expect(result.files).toEqual([]);
      expect(result.image.status).toBe('failed');
      expect(result.image.error).toBeTruthy();
    }
    expect(
      await fetchSupplierImage(
        { product: { links: [] } },
        {
          download: () => {
            throw new Error('Unexpected request');
          },
        },
      ),
    ).toMatchObject({ image: { status: 'missing', error: '' }, files: [] });
  });
  it('stores images in SQLite once, preserves manual files/counts, and retains the previous picture on failure', async () => {
    const db = await openDatabase();
    db.attach({ id: 'manual', name: 'mine.png', kind: 'Image', mime: 'image/png', data: png });
    db.put(part());
    let imageDownload = download;
    const refresh = () =>
      refreshSupplierRecords({
        records: db.records('component'),
        provider: 'per-part',
        signal: new AbortController().signal,
        getCurrent: (id) => db.records('component').find((c) => c.id === id),
        fetchProduct: response,
        downloadImage: (...args) => imageDownload(...args),
        save: async (record, files) =>
          db.transaction(() => {
            files.forEach((f) => db.attach(f));
            db.put(record);
          }),
      });
    await refresh();
    await refresh();
    expect(db.attachments()).toHaveLength(2);
    const saved = db.records('component')[0];
    expect(saved.attachmentIds).toHaveLength(2);
    expect(saved.attachmentIds[0]).toBe('manual');
    expect(saved.stock.count).toBe(5);
    imageDownload = async () => {
      throw new Error('HTTP 403');
    };
    expect(await refresh()).toMatchObject({ updated: 1, failed: 0 });
    const reopened = await openDatabase(db.export());
    const current = reopened.records('component')[0];
    expect(current.attachmentIds).toEqual(saved.attachmentIds);
    expect(reopened.attachment(current.supplierData.LCSC.image.attachmentId).data).toEqual(png);
    expect(current.supplierData.LCSC).toMatchObject({
      quantity: 99,
      error: '',
      image: { error: 'HTTP 403' },
    });
    const warning = supplierWarning(current.supplierData.LCSC);
    expect(warning.messages).toContain('Image download failed: HTTP 403');
    expect(
      warningState(warning, { [warning.key]: resolveWarning(warning, { mode: 'accepted' }) })
        .status,
    ).toBe('accepted');
    reopened.close();
    db.close();
  });
  it('discards an image after cancellation, deletion, or a changed identity and keeps edits during downloading', async () => {
    for (const change of ['abort', 'delete', 'identity', 'count']) {
      let current = part();
      const controller = new AbortController();
      const save = vi.fn();
      await refreshSupplierRecords({
        records: [current],
        provider: 'per-part',
        signal: controller.signal,
        getCurrent: () => current,
        fetchProduct: response,
        save,
        downloadImage: async () => {
          if (change === 'abort') controller.abort();
          if (change === 'delete') current = null;
          if (change === 'identity') current = { ...current, mpn: 'OTHER' };
          if (change === 'count') current = { ...current, stock: { ...current.stock, count: 3 } };
          return download();
        },
      });
      if (change === 'count') expect(save.mock.calls[0][0].stock.count).toBe(3);
      else expect(save).not.toHaveBeenCalled();
    }
  });
  it('does not request images for an unverified product identity', async () => {
    const c = part(),
      downloader = vi.fn();
    await refreshSupplierRecords({
      records: [c],
      provider: 'per-part',
      signal: new AbortController().signal,
      getCurrent: () => c,
      save: vi.fn(),
      downloadImage: downloader,
      fetchProduct: async () => parseSupplierHTML(product('/wrong.png', 'OTHER'), url),
    });
    expect(downloader).not.toHaveBeenCalled();
  });
  it('keeps refreshes in older editors while honoring removals and replacing superseded images', () => {
    const initial = { ...part(), attachmentIds: ['manual', 'supplier-image-a'] };
    const current = { ...initial, attachmentIds: ['manual', 'supplier-image-b'] };
    expect(preserveRefreshedImages(initial, initial, current).attachmentIds).toEqual(
      current.attachmentIds,
    );
    expect(
      preserveRefreshedImages(initial, initial, current, ['supplier-image-b']).attachmentIds,
    ).toEqual(['manual']);
    const next = { ...current, attachmentIds: ['manual', 'supplier-image-c'] };
    expect(preserveRefreshedImages(current, initial, next).attachmentIds).toEqual(
      next.attachmentIds,
    );
  });
});
