import { parseSExpression } from './preview/kicad';
import { fetchAsset } from './suppliers';

export const KICAD_VERSION = '10.0.6';
const base = 'https://gitlab.com/kicad/libraries';
const norm = (s = '') => s.trim().toLowerCase();
export function cadIdentity(c) {
  return JSON.stringify([c.mpn || c.name, c.manufacturer, c.package].map((v) => norm(v)));
}
export function cadMatchFor(c, id) {
  const match = c?.kicad?.matches?.[id];
  if (!match) return { quality: 'unverified', basis: 'Compatibility has not been assessed.' };
  if (match.identity !== cadIdentity(c))
    return {
      ...match,
      quality: 'unverified',
      basis: 'Component identity or package changed. Review this match again.',
    };
  return match;
}
export function cadMatchLabel(match) {
  return match.quality === 'exact'
    ? match.verified
      ? '1:1 — verified'
      : '1:1 library match'
    : match.quality === 'nearest'
      ? 'Nearest match'
      : 'Unverified';
}
export function mergeCadMatches(component, incoming) {
  const matches = { ...component.kicad?.matches };
  for (const [id, match] of Object.entries(incoming)) {
    if (!matches[id]?.reviewed || matches[id].identity !== cadIdentity(component))
      matches[id] = match;
  }
  return matches;
}
export function footprintUrl(reference, version = KICAD_VERSION) {
  const parts = /^([A-Za-z0-9_+.,-]+):([A-Za-z0-9_+.,() -]+)$/.exec(reference || '');
  if (!parts || parts.slice(1).some((v) => v === '..' || v === '.'))
    throw new Error('Use a KiCad Library:Footprint reference.');
  return `${base}/kicad-footprints/-/raw/${version}/${encodeURIComponent(parts[1])}.pretty/${encodeURIComponent(parts[2])}.kicad_mod`;
}
export function packageShape(value = '') {
  const s = value.toUpperCase();
  const p =
    /(?:^|[^A-Z])(TSSOP|VSSOP|SSOP|MSOP|SOIC|SOP|LQFP|TQFP|QFP|QFN|DFN|SON|PDIP|DIP|SOT|BGA|LGA)[-_ ]?(\d+)/.exec(
      s,
    );
  const size = /(\d+(?:\.\d+)?)\s*[X×]\s*(\d+(?:\.\d+)?)\s*MM/.exec(s);
  const pitch = /(?:^|[_ -])P(\d+(?:\.\d+)?)MM/.exec(s);
  return {
    family: p ? { SOP: 'SOIC', PDIP: 'DIP' }[p[1]] || p[1] : '',
    pins: p ? Number(p[2]) : null,
    size: size
      ? size
          .slice(1)
          .map(Number)
          .sort((a, b) => a - b)
          .join('x')
      : '',
    pitch: pitch ? Number(pitch[1]) : null,
  };
}
function packageConflict(a, b) {
  return (
    (a.family && b.family && a.family !== b.family) ||
    (a.pins && b.pins && a.pins !== b.pins) ||
    (a.size && b.size && a.size !== b.size) ||
    (a.pitch && b.pitch && a.pitch !== b.pitch)
  );
}
export function findKiCadMatches(c, catalog, query = '') {
  const entries = new Map(),
    part = norm(c.mpn || c.name),
    shape = packageShape(c.package);
  const add = (reference, quality, basis, score, symbol) => {
    if (!catalog.footprints.includes(reference)) return;
    if (!entries.has(reference) || entries.get(reference).score < score)
      entries.set(reference, { reference, quality, basis, score, symbol });
  };
  if (part)
    for (const [symbol, reference] of catalog.symbols) {
      if (norm(symbol.split(':')[1]) === part) {
        const conflict = packageConflict(shape, packageShape(reference.split(':')[1]));
        add(
          reference,
          conflict ? 'nearest' : 'exact',
          conflict
            ? `KiCad ${symbol} uses this footprint, but your stored package (${c.package}) conflicts. Check the package variant.`
            : `Exact part-name match to KiCad ${symbol} and its assigned footprint. Verify the physical part against its datasheet.`,
          conflict ? 100 : 1000,
          symbol,
        );
      }
    }
  if (c.kicad?.footprint)
    add(
      c.kicad.footprint,
      'nearest',
      'Saved library reference. Pinout and dimensions have not been verified for this part.',
      900,
    );
  const frequency = new Map();
  for (const [, reference] of catalog.symbols)
    frequency.set(reference, (frequency.get(reference) || 0) + 1);
  const q = norm(query);
  const passive = {
    Resistors: 'Resistor_SMD:R_',
    Capacitors: 'Capacitor_SMD:C_',
    Inductors: 'Inductor_SMD:L_',
  }[c.category];
  const chip = /\b(0201|0402|0603|0805|1206|1210|1812|2010|2512)\b/.exec(c.package || '')?.[1];
  for (const reference of catalog.footprints) {
    const name = reference.split(':')[1],
      candidate = packageShape(name);
    if (q) {
      const terms = q.split(/\s+/).filter(Boolean);
      if (!terms.every((t) => norm(reference).includes(t))) continue;
      add(
        reference,
        'nearest',
        'Library search result. Verify pin numbering, pitch, dimensions, and exposed pads.',
        800 + (norm(reference) === q ? 90 : 0),
      );
    } else if (
      shape.family &&
      candidate.family === shape.family &&
      candidate.pins === shape.pins &&
      !packageConflict(shape, candidate)
    ) {
      add(
        reference,
        'nearest',
        `Package-based suggestion for ${c.package}; no exact KiCad part association was found. Check dimensions, pitch, exposed pads and pin numbering.`,
        500 +
          Math.min(20, Math.floor(Math.log2((frequency.get(reference) || 0) + 1) * 2)) -
          (/_HandSolder|_ThermalVias|^JEITA_/.test(name) ? 20 : 0),
      );
    } else if (passive && chip && reference.startsWith(`${passive}${chip}_`)) {
      add(
        reference,
        'nearest',
        `Package-based ${chip} suggestion. Check body dimensions and pad geometry against the datasheet.`,
        500 - (/_HandSolder/.test(name) ? 20 : 0),
      );
    }
  }
  const values = [...entries.values()];
  if (values.filter((v) => v.quality === 'exact').length > 1) {
    for (const v of values)
      if (v.quality === 'exact') {
        v.quality = 'nearest';
        v.basis =
          'This part name has multiple KiCad footprint associations. Select and verify the package variant before treating it as a 1:1 match.';
      }
  }
  return values
    .filter((v) => !q || q.split(/\s+/).every((t) => norm(v.reference).includes(t)))
    .sort((a, b) => b.score - a.score || a.reference.localeCompare(b.reference))
    .slice(0, 12);
}
export function referencedModels(footprintText) {
  const root = parseSExpression(footprintText);
  if (!['footprint', 'module'].includes(root[0]))
    throw new Error('The downloaded file is not a KiCad footprint.');
  const entries = root.filter((n) => Array.isArray(n) && n[0] === 'model');
  const models = [],
    warnings = [];
  for (const entry of entries) {
    const raw = entry[1] || '';
    const m =
      /^\$\{(?:KICAD\d*_3DMODEL_DIR|KISYS3DMOD)\}\/([A-Za-z0-9_+.,-]+\.3dshapes)\/([A-Za-z0-9_+.,() -]+\.(?:step|stp|wrl))$/i.exec(
        raw,
      );
    if (!m || m[2].startsWith('..')) {
      warnings.push(`Model reference cannot be fetched from the official library: ${raw}`);
      continue;
    }
    const filename = m[2].replace(/\.wrl$/i, '.step');
    const path = `${m[1]}/${filename}`;
    if (models.some((x) => x.path === path)) continue;
    const transform = entry.filter(
      (n) => Array.isArray(n) && ['offset', 'scale', 'rotate'].includes(n[0]),
    );
    const adjusted = transform.some((n) => {
      const xyz = n
        .find((v) => Array.isArray(v) && v[0] === 'xyz')
        ?.slice(1)
        .map(Number);
      return xyz?.some((v) => v !== (n[0] === 'scale' ? 1 : 0));
    });
    models.push({ path, name: filename, adjusted });
  }
  return { root, models, warnings };
}
async function assetEntry(asset, kind, sourceUrl, candidate, component, basis) {
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', asset.data)))
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('');
  const id = `kicad-${kind === 'Footprint' ? 'fp' : '3d'}-${hash}`;
  return {
    file: { ...asset, kind, id },
    match: {
      quality: candidate.quality,
      basis,
      sourceUrl,
      footprint: candidate.reference,
      identity: cadIdentity(component),
      version: KICAD_VERSION,
    },
  };
}
export async function fetchKiCadBundle(
  component,
  candidate,
  { signal, download = fetchAsset } = {},
) {
  const url = footprintUrl(candidate.reference);
  const fp = await download(url, { signal });
  signal?.throwIfAborted();
  const text = new TextDecoder().decode(fp.data),
    parsed = referencedModels(text);
  if (parsed.root[1] !== candidate.reference.split(':')[1])
    throw new Error('The downloaded footprint name does not match the selected library entry.');
  const first = await assetEntry(
    { ...fp, name: `${parsed.root[1]}.kicad_mod` },
    'Footprint',
    url,
    candidate,
    component,
    candidate.basis,
  );
  const files = [first.file],
    matches = { [first.file.id]: first.match },
    warnings = [...parsed.warnings];
  if (!parsed.models.length)
    warnings.push(
      'This footprint has no downloadable STEP model reference. The footprint can still be saved.',
    );
  for (const model of parsed.models.slice(0, 8)) {
    signal?.throwIfAborted();
    const modelUrl = `${base}/kicad-packages3D/-/raw/${KICAD_VERSION}/${model.path.split('/').map(encodeURIComponent).join('/')}`;
    try {
      const asset = await download(modelUrl, { signal });
      signal?.throwIfAborted();
      if (!/^\s*ISO-10303-21;/i.test(new TextDecoder().decode(asset.data.slice(0, 128))))
        throw new Error('The response is not a STEP model.');
      const quality = model.adjusted ? 'nearest' : candidate.quality;
      const basis = `Model referenced by ${candidate.reference}. ${candidate.basis}${model.adjusted ? ' This footprint applies a model transform; the preview shows the standalone model.' : ''}`;
      const item = await assetEntry(
        { ...asset, name: model.name },
        '3D model',
        modelUrl,
        { ...candidate, quality },
        component,
        basis,
      );
      files.push(item.file);
      matches[item.file.id] = item.match;
    } catch (e) {
      signal?.throwIfAborted();
      warnings.push(`${model.name}: ${e.message}`);
    }
  }
  if (parsed.models.length > 8)
    warnings.push('Only the first eight distinct model references were fetched.');
  signal?.throwIfAborted();
  return { files, matches, warnings, footprint: candidate.reference, symbol: candidate.symbol };
}
