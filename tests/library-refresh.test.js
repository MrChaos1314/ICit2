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
import { newComponent } from '../src/lib/model';
import { bulkCadCandidate, refreshLibraryRecords } from '../src/lib/library-refresh';

const ref = 'Package_SO:SOIC-8_3.9x4.9mm_P1.27mm';
const catalog = { footprints: [ref], symbols: [['Timer:TEST', ref]] };
const bytes = (text) => new TextEncoder().encode(text);
const image = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
    'base64',
  ),
);
const part = () => ({
  ...newComponent(),
  name: 'My part',
  mpn: 'TEST',
  supplier: 'LCSC',
  supplierPart: 'C111',
  package: 'SOIC-8',
  stock: { mode: 'exact', count: 5, level: 'Unknown', lowAt: 2 },
});
const product = async () => {
  const c = part();
  return {
    component: {
      ...c,
      supplierData: {
        LCSC: {
          provider: 'LCSC',
          url: 'https://www.lcsc.com/product-detail/C111.html',
          partNumber: 'C111',
          availability: 'In stock',
          quantity: 123,
          error: '',
          product: {
            category: 'Integrated circuits',
            attributes: [{ name: 'Supplier category', value: 'Timers/ICs' }],
            links: [
              {
                id: 'image-link',
                kind: 'Image',
                url: 'https://example.com/part.png',
                label: 'Photo',
              },
              {
                id: 'pdf-link',
                kind: 'Datasheet',
                url: 'https://example.com/part.pdf',
                label: 'Datasheet',
              },
            ],
          },
        },
      },
    },
  };
};
const download = async (url) => ({
  name: url.split('/').at(-1),
  mime: 'application/octet-stream',
  data: url.endsWith('.png')
    ? image
    : bytes(
        url.endsWith('.pdf')
          ? '%PDF-1.4\nfixture'
          : url.endsWith('.kicad_mod')
            ? `(footprint "${ref.split(':')[1]}" (model "\${KICAD10_3DMODEL_DIR}/Package_SO.3dshapes/Shared.step"))`
            : 'ISO-10303-21;\nHEADER;\nENDSEC;',
      ),
});
const run = (db, overrides = {}) =>
  refreshLibraryRecords({
    kind: 'resources',
    records: db.records('component'),
    signal: new AbortController().signal,
    fetchProduct: product,
    download,
    loadCatalog: async () => catalog,
    getCurrent: (id) => db.records('component').find((c) => c.id === id),
    save: async (c, files) =>
      db.transaction(() => {
        files.forEach((f) => db.attach(f));
        db.put(c);
      }),
    ...overrides,
  });

describe('bulk category and resource refresh', () => {
  it('fetches only categories, preserves manual choices by default, and allows explicit replacement', async () => {
    const db = await openDatabase();
    const original = db.put(part());
    const manual = db.put({ ...part(), category: 'Resistors', categoryOrigin: { mode: 'manual' } });
    const fetchProduct = vi.fn(product),
      noDownloads = vi.fn();
    const report = await run(db, { kind: 'categories', fetchProduct, download: noDownloads });
    expect(report).toMatchObject({ updated: 1, skipped: 1, failed: 0 });
    expect(fetchProduct).toHaveBeenCalledTimes(1);
    expect(noDownloads).not.toHaveBeenCalled();
    expect(db.records('component').find((c) => c.id === original.id)).toMatchObject({
      category: 'Integrated circuits',
      stock: original.stock,
      package: 'SOIC-8',
    });
    expect(db.records('component').find((c) => c.id === original.id).supplierData).toEqual(
      original.supplierData,
    );
    expect(db.records('component').find((c) => c.id === manual.id)).toEqual(manual);
    await run(db, { kind: 'categories', options: { replaceManual: true } });
    expect(db.records('component').every((c) => c.category === 'Integrated circuits')).toBe(true);
    db.close();
  });
  it('keeps concurrent stock and category edits even when replacement was selected', async () => {
    const db = await openDatabase();
    const c = db.put(part());
    await run(db, {
      kind: 'categories',
      options: { replaceManual: true },
      fetchProduct: async () => {
        db.put({
          ...c,
          category: 'Modules',
          categoryOrigin: { mode: 'manual' },
          stock: { ...c.stock, count: 9 },
        });
        return product();
      },
    });
    expect(db.records('component')[0]).toMatchObject({ category: 'Modules', stock: { count: 9 } });
    db.close();
  });
  it('saves offline images, PDFs and real model references without duplicating files or replacing manual assessments', async () => {
    const db = await openDatabase();
    const manualId = db.attach({
      kind: 'Image',
      name: 'My photo.png',
      mime: 'image/png',
      data: image,
    });
    const initial = db.put({ ...part(), attachmentIds: [manualId] });
    expect(await run(db)).toMatchObject({ updated: 1, failed: 0 });
    const current = db.records('component')[0];
    expect(current).toMatchObject({
      stock: initial.stock,
      category: initial.category,
      package: initial.package,
    });
    expect(current.attachmentIds).toHaveLength(5);
    expect(current.attachmentIds[0]).toBe(manualId);
    expect(Object.values(current.kicad.matches).every((m) => m.quality === 'exact')).toBe(true);
    const model = db.attachments().find((a) => a.kind === '3D model');
    expect(model.name).toBe('Shared.step');
    db.put({
      ...current,
      kicad: {
        ...current.kicad,
        matches: {
          ...current.kicad.matches,
          [model.id]: { ...current.kicad.matches[model.id], reviewed: true, quality: 'nearest' },
        },
      },
    });
    await run(db);
    expect(db.attachments()).toHaveLength(5);
    expect(db.records('component')[0].attachmentIds).toHaveLength(5);
    expect(db.records('component')[0].kicad.matches[model.id]).toMatchObject({
      reviewed: true,
      quality: 'nearest',
    });
    const reopened = await openDatabase(db.export());
    expect(reopened.records('component')).toEqual(db.records('component'));
    expect(reopened.attachments()).toHaveLength(5);
    reopened.close();
    db.close();
  });
  it('keeps cached files on download failures and replaces only a prior fetched PDF when its content changes', async () => {
    const db = await openDatabase();
    db.put(part());
    await run(db, { options: { kicad: false } });
    const before = db.records('component')[0];
    const failed = await run(db, {
      options: { kicad: false },
      download: async () => {
        throw new Error('Offline');
      },
    });
    expect(failed.results[0].message).toContain('Offline');
    expect(db.records('component')[0].attachmentIds).toEqual(before.attachmentIds);
    await run(db, {
      options: { images: false, kicad: false },
      download: async (url) => ({ ...(await download(url)), data: bytes('%PDF-1.4\nupdated') }),
    });
    const after = db.records('component')[0];
    expect(after.attachmentIds).toHaveLength(2);
    expect(after.attachmentIds).not.toContain(
      before.resourceDownloads['https://example.com/part.pdf'].attachmentId,
    );
    expect(after.attachmentIds).toContain(before.supplierData.LCSC.image.attachmentId);
    db.close();
  });
  it('rejects mismatched identities and HTML masquerading as a PDF', async () => {
    const db = await openDatabase();
    const c = db.put(part());
    const mismatch = await run(db, {
      kind: 'categories',
      fetchProduct: async () => {
        const p = await product();
        p.component.mpn = 'WRONG';
        return p;
      },
    });
    expect(mismatch.failed).toBe(1);
    expect(db.records('component')[0]).toEqual(c);
    const html = await run(db, {
      options: { images: false, kicad: false },
      download: async () => ({ data: bytes('<html>blocked</html>') }),
    });
    expect(html.results[0].message).toContain('did not return a PDF');
    expect(db.attachments()).toHaveLength(0);
    expect(db.records('component')[0].links.some((l) => l.kind === 'Datasheet')).toBe(true);
    db.close();
  });
  it('does not save late results after cancellation, deletion or supplier-source changes', async () => {
    for (const action of ['cancel', 'delete', 'source']) {
      const db = await openDatabase();
      const c = db.put(part()),
        controller = new AbortController();
      await run(db, {
        options: { kicad: false },
        signal: controller.signal,
        download: async (url) => {
          if (action === 'cancel') controller.abort();
          if (action === 'delete') db.remove(c);
          if (action === 'source') db.put({ ...c, supplierPart: 'C222' });
          return download(url);
        },
      });
      expect(db.attachments()).toHaveLength(0);
      expect(db.records('component')[0]?.attachmentIds || []).toEqual([]);
      db.close();
    }
  });
  it('leaves KiCad results unapplied when identity changes during the download', async () => {
    const db = await openDatabase();
    const c = db.put(part());
    const result = await run(db, {
      options: { images: false, datasheets: false },
      download: async (url) => {
        db.put({ ...c, package: 'QFN-56' });
        return download(url);
      },
    });
    expect(result.results[0].message).toContain('identity or footprint choice changed');
    expect(db.attachments()).toHaveLength(0);
    db.close();
  });
  it('requires explicit nearest matching and gives saved footprints precedence', () => {
    const generic = { ...part(), mpn: 'UNKNOWN' };
    expect(bulkCadCandidate(generic, catalog)).toBeUndefined();
    expect(bulkCadCandidate(generic, catalog, true)).toMatchObject({
      reference: ref,
      quality: 'nearest',
    });
    expect(bulkCadCandidate({ ...generic, kicad: { footprint: ref } }, catalog)).toMatchObject({
      reference: ref,
    });
    expect(
      bulkCadCandidate({ ...part(), kicad: { footprint: 'Missing:Choice' } }, catalog, true),
    ).toBeUndefined();
  });
  it('stops the batch on persistence failure instead of claiming saved results', async () => {
    const db = await openDatabase();
    db.put(part());
    db.put(part());
    const fetchProduct = vi.fn(product);
    await expect(
      run(db, {
        kind: 'categories',
        fetchProduct,
        save: async () => {
          throw new Error('Storage full');
        },
      }),
    ).rejects.toThrow('Storage full');
    expect(fetchProduct).toHaveBeenCalledTimes(1);
    db.close();
  });
});
