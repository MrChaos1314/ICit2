import { describe, it, expect, vi } from 'vitest';
import catalog from '../src/data/kicad-index.json';
import { newComponent } from '../src/lib/model';
import {
  findKiCadMatches,
  packageShape,
  referencedModels,
  fetchKiCadBundle,
  footprintUrl,
  cadIdentity,
  cadMatchFor,
  mergeCadMatches,
} from '../src/lib/kicad-matching';
const ref = 'Package_SO:SOIC-8_3.9x4.9mm_P1.27mm';
const component = { ...newComponent(), name: 'Test IC', mpn: 'TEST', package: 'SOIC-8' };
const candidate = { reference: ref, quality: 'nearest', basis: 'Package-based suggestion.' };
const bytes = (text) => new TextEncoder().encode(text);
const fp = (
  models = '(model "${KICAD10_3DMODEL_DIR}/Package_SO.3dshapes/Different_Model.step" (offset (xyz 0 0 0)) (scale (xyz 1 1 1)) (rotate (xyz 0 0 0)))',
) => `(footprint "SOIC-8_3.9x4.9mm_P1.27mm" ${models})`;
const download = vi.fn(async (url) => ({
  name: 'download',
  mime: 'application/octet-stream',
  data: bytes(url.endsWith('.kicad_mod') ? fp() : 'ISO-10303-21;\nHEADER;\nENDSEC;'),
}));

describe('offline KiCad matching and downloaded bundles', () => {
  it('accepts every bundled official footprint name, including comma-based metric names', () => {
    for (const ref of catalog.footprints) expect(() => footprintUrl(ref)).not.toThrow();
    const name =
      'Connector_Phoenix_GMSTB:PhoenixContact_GMSTBA_2,5_10-G-7,62_1x10_P7.62mm_Horizontal';
    expect(footprintUrl(name)).toContain('2%2C5_10-G-7%2C62');
    const parsed = referencedModels(
      fp('(model "${KICAD10_3DMODEL_DIR}/Connector_Phoenix_GMSTB.3dshapes/Phoenix_2,5.step")'),
    );
    expect(parsed.models[0].name).toBe('Phoenix_2,5.step');
  });

  it('matches exact KiCad part identity but leaves package-only suggestions approximate', () => {
    const rp = findKiCadMatches({ ...component, mpn: 'RP2040', package: 'QFN-56' }, catalog);
    expect(rp[0]).toMatchObject({ quality: 'exact', symbol: 'MCU_RaspberryPi:RP2040' });
    expect(rp[0].reference).toContain('QFN-56-1EP_7x7mm');
    const generic = findKiCadMatches(component, catalog);
    expect(generic.length).toBeGreaterThan(0);
    expect(generic.every((x) => x.quality === 'nearest')).toBe(true);
    expect(generic.every((x) => packageShape(x.reference.split(':')[1]).pins === 8)).toBe(true);
    expect(findKiCadMatches({ ...component, package: '', mpn: 'NO-SUCH-IC' }, catalog)).toEqual([]);
  });
  it('does not call conflicting packages or ambiguous part names exact', () => {
    const conflicts = findKiCadMatches({ ...component, mpn: 'RP2040', package: 'QFN-48' }, catalog);
    expect(conflicts.every((c) => c.quality === 'nearest')).toBe(true);
    expect(conflicts[0].reference).toContain('QFN-48');
    const other = 'Package_SO:SOIC-8_5.3x5.3mm_P1.27mm';
    const ambiguous = findKiCadMatches(component, {
      footprints: [ref, other],
      symbols: [
        ['One:TEST', ref],
        ['Two:TEST', other],
      ],
    });
    expect(ambiguous.every((c) => c.quality === 'nearest')).toBe(true);
    expect(ambiguous[0].basis).toContain('multiple');
  });
  it('respects dimensions and family/pin count when choosing approximate candidates', () => {
    const options = findKiCadMatches(
      { ...component, package: 'SOIC-8 3.9x4.9mm P1.27mm' },
      catalog,
    );
    expect(options.length).toBeGreaterThan(0);
    expect(
      options.every((c) => {
        const p = packageShape(c.reference.split(':')[1]);
        return p.family === 'SOIC' && p.pins === 8 && p.size === '3.9x4.9' && p.pitch === 1.27;
      }),
    ).toBe(true);
    expect(
      findKiCadMatches(
        { ...component, category: 'Capacitors', package: '0603', mpn: 'TESTCAP' },
        catalog,
      ).every((c) => c.reference.startsWith('Capacitor_SMD:C_0603_')),
    ).toBe(true);
  });
  it('searches explicit names without treating a saved name as compatibility evidence', () => {
    const matches = findKiCadMatches(
      { ...component, kicad: { footprint: ref } },
      catalog,
      'SOIC-8_3.9x4.9mm_P1.27mm',
    );
    expect(matches[0]).toMatchObject({ reference: ref, quality: 'nearest' });
    expect(footprintUrl(ref)).toContain(
      '/10.0.6/Package_SO.pretty/SOIC-8_3.9x4.9mm_P1.27mm.kicad_mod',
    );
    expect(() => footprintUrl('../../private:part')).toThrow('Library:Footprint');
  });
  it('uses referenced model names, deduplicates references, and never follows external/private paths', () => {
    const parsed = referencedModels(
      fp(
        '(model "${KICAD10_3DMODEL_DIR}/Package_SO.3dshapes/Body.wrl") (model "${KICAD9_3DMODEL_DIR}/Package_SO.3dshapes/Body.step") (model "http://localhost/private.step") (model "${KICAD10_3DMODEL_DIR}/../secret.step")',
      ),
    );
    expect(parsed.models).toHaveLength(1);
    expect(parsed.models[0].name).toBe('Body.step');
    expect(parsed.warnings).toHaveLength(2);
  });
  it('bundles matching geometry with stable IDs, source links and compatibility evidence', async () => {
    download.mockClear();
    const result = await fetchKiCadBundle(component, candidate, { download });
    expect(result.files.map((f) => f.kind)).toEqual(['Footprint', '3D model']);
    expect(result.files[1].name).toBe('Different_Model.step');
    expect(download.mock.calls[1][0]).toContain('Package_SO.3dshapes/Different_Model.step');
    expect(result.matches[result.files[1].id]).toMatchObject({
      quality: 'nearest',
      identity: cadIdentity(component),
      footprint: ref,
    });
    const again = await fetchKiCadBundle(component, candidate, { download });
    expect(again.files.map((f) => f.id)).toEqual(result.files.map((f) => f.id));
  });
  it('retains the footprint when a model is missing or its response is HTML', async () => {
    for (const missing of [true, false]) {
      const result = await fetchKiCadBundle(component, candidate, {
        download: async (url) => {
          if (url.endsWith('.kicad_mod')) return { data: bytes(fp()) };
          if (missing) throw new Error('HTTP 404');
          return { data: bytes('<html>Not a model</html>') };
        },
      });
      expect(result.files).toHaveLength(1);
      expect(result.warnings.join()).toContain(missing ? 'HTTP 404' : 'not a STEP');
    }
  });
  it('rejects mismatched or malformed footprints and aborts without returning partial files', async () => {
    for (const value of ['(footprint "Wrong")', '<html>Login</html>']) {
      await expect(
        fetchKiCadBundle(component, candidate, { download: async () => ({ data: bytes(value) }) }),
      ).rejects.toThrow();
    }
    const controller = new AbortController();
    await expect(
      fetchKiCadBundle(component, candidate, {
        signal: controller.signal,
        download: async (url) => {
          const result = await download(url);
          controller.abort();
          return result;
        },
      }),
    ).rejects.toThrow();
  });
  it('downgrades transformed models independently of exact footprints', async () => {
    const result = await fetchKiCadBundle(
      component,
      { ...candidate, quality: 'exact' },
      {
        download: async (url) => ({
          data: bytes(
            url.endsWith('.kicad_mod')
              ? fp(
                  '(model "${KICAD10_3DMODEL_DIR}/Package_SO.3dshapes/Body.step" (offset (xyz 0 0 1)))',
                )
              : 'ISO-10303-21;',
          ),
        }),
      },
    );
    expect(result.matches[result.files[0].id].quality).toBe('exact');
    expect(result.matches[result.files[1].id].quality).toBe('nearest');
  });
  it('keeps manual reviews on repeat fetches and requires rechecking after a part/package edit', () => {
    const reviewed = {
      ...component,
      kicad: {
        matches: {
          f: { quality: 'exact', verified: true, reviewed: true, identity: cadIdentity(component) },
        },
      },
    };
    expect(mergeCadMatches(reviewed, { f: { quality: 'nearest' } }).f.quality).toBe('exact');
    expect(cadMatchFor({ ...reviewed, package: 'SOIC-16' }, 'f').quality).toBe('unverified');
    expect(cadMatchFor(reviewed, 'f').quality).toBe('exact');
  });
});
