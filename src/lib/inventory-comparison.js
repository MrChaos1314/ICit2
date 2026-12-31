import { partKey, referenceList, candidateFor, supplierMatch } from './bom';
import { componentIdentities } from './duplicates';

const live = (components) => components.filter((c) => !c.deleted);
function identityKeys(c) {
  return [
    ...(partKey(c.mpn) ? [`mpn:${partKey(c.mpn)}`] : []),
    ...componentIdentities(c)
      .filter((i) => partKey(i.supplier) && partKey(i.supplierPart))
      .map((i) => JSON.stringify(['sku', partKey(i.supplier), partKey(i.supplierPart)])),
  ];
}
function conflicts(a, b) {
  const reasons = [];
  for (const [field, label] of [
    ['mpn', 'MPN'],
    ['manufacturer', 'Manufacturer'],
  ]) {
    if (partKey(a[field]) !== partKey(b[field]) && (a[field] || b[field]))
      reasons.push(`${label} differs or is missing.`);
  }
  const ap = partKey(a.package),
    bp = partKey(b.package);
  const af = partKey(a.kicad?.footprint),
    bf = partKey(b.kicad?.footprint);
  if (ap && bp && ap !== bp) reasons.push('Package differs.');
  if (af && bf && af !== bf) reasons.push('Footprint differs.');
  if (!(ap && bp) && !(af && bf) && (ap || af) !== (bp || bf))
    reasons.push('Package / footprint differs or is missing.');
  return reasons;
}
export function createInventoryMatcher(components) {
  const index = new Map();
  for (const c of live(components))
    for (const key of identityKeys(c)) {
      if (!index.has(key)) index.set(key, new Map());
      index.get(key).set(c.id, c);
    }
  return (source, bomRow) => {
    const keys = identityKeys(source),
      found = new Map();
    for (const key of keys) for (const [id, c] of index.get(key) || []) found.set(id, c);
    const candidates = [...found.values()];
    if (!keys.length)
      return {
        status: 'unidentified',
        candidates,
        reasons: ['No MPN or supplier-qualified part number.'],
      };
    if (!candidates.length)
      return {
        status: 'missing',
        candidates,
        reasons: ['No matching part number in this inventory.'],
      };
    if (candidates.length > 1)
      return {
        status: 'review',
        candidates,
        reasons: [
          'Multiple records share these identifiers. Review the bins or conflicting part numbers.',
        ],
      };
    const candidate = candidates[0];
    // BOM imports use a single field for either a package or a KiCad footprint.
    const footprint = partKey(bomRow?.package);
    const requested =
      footprint && footprint === partKey(candidate.kicad?.footprint)
        ? { ...source, package: '', kicad: { footprint } }
        : source;
    const reasons = conflicts(requested, candidate);
    if (bomRow) {
      const { warning } = supplierMatch(bomRow, candidate);
      if (warning) reasons.push(warning);
    }
    return {
      status: reasons.length ? 'review' : 'match',
      candidates,
      component: candidates[0],
      reasons,
    };
  };
}

export function compareInventories(current, other) {
  const match = createInventoryMatcher(other),
    used = new Map();
  const rows = live(current).map((component) => {
    const result = match(component);
    for (const c of result.candidates) used.set(c.id, (used.get(c.id) || 0) + 1);
    return { ...result, current: component, id: `current:${component.id}` };
  });
  for (const row of rows) {
    if (row.candidates.some((c) => used.get(c.id) > 1)) {
      row.status = 'review';
      row.reasons.push('Multiple records in the current inventory refer to the same other part.');
    }
  }
  for (const component of live(other))
    if (!used.has(component.id))
      rows.push({
        id: `other:${component.id}`,
        status: 'other',
        candidates: [component],
        component,
        reasons: [],
      });
  return rows;
}

// Read-only allocation: never shares local record IDs/approvals with another vault,
// and checks the total demand for each part before reporting availability.
export function compareProject(project, current, other, boards) {
  const count = Number(boards),
    currentById = new Map(live(current).map((c) => [c.id, c]));
  const matchCurrent = createInventoryMatcher(current),
    matchOther = createInventoryMatcher(other);
  const errors = [],
    references = new Set();
  if (!/^\d+$/.test(String(boards).trim()) || !Number.isSafeInteger(count) || count < 1)
    errors.push('Build quantity must be a positive whole number.');
  const rows = project.rows.map((row) => {
    if (row.skip) return { row, skipped: true, reasons: [] };
    const reasons = [],
      quantity = Number(row.quantity),
      needed = quantity * count;
    if (
      !/^\d+$/.test(String(row.quantity).trim()) ||
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      !Number.isSafeInteger(needed) ||
      needed < 1
    )
      reasons.push('Invalid quantity or total consumption.');
    try {
      const refs = referenceList(row.references);
      for (const ref of refs) {
        if (references.has(ref)) reasons.push(`Reference ${ref} is repeated.`);
        references.add(ref);
      }
      if (refs.length && refs.length !== quantity)
        reasons.push('Quantity differs from the number of designators.');
    } catch (e) {
      reasons.push(e.message);
    }
    if (row.dnp) reasons.push('DNP line is included; review it in Project BOMs.');
    const selected = currentById.get(row.componentId);
    // Missing BOM identifiers may be supplied by an explicitly selected local part.
    // Requested BOM identifiers always take precedence over that selection.
    const requirement = { ...selected, ...row, alternateSuppliers: [] };
    if (row.package) requirement.kicad = {};
    for (const key of ['mpn', 'manufacturer', 'package'])
      requirement[key] = row[key] || selected?.[key] || '';
    if (!row.supplierPart) {
      requirement.supplier = selected?.supplier || '';
      requirement.supplierPart = selected?.supplierPart || '';
      requirement.alternateSuppliers = selected?.alternateSuppliers || [];
    }
    let own;
    if (selected) {
      const warnings = candidateFor(row, selected).warnings;
      own = {
        status: warnings.length && !row.approved ? 'review' : 'match',
        component: selected,
        reasons: warnings.length && !row.approved ? warnings : [],
      };
    } else if (row.componentId) {
      own = { status: 'review', reasons: ['The saved component is no longer in this inventory.'] };
    } else own = matchCurrent(requirement, row);
    return { row, needed, reasons, current: own, other: matchOther(requirement, row) };
  });
  const sides = {};
  for (const side of ['current', 'other']) {
    const allocations = new Map();
    for (const line of rows) {
      if (line.skipped || line[side].status !== 'match') continue;
      const c = line[side].component;
      allocations.set(c.id, (allocations.get(c.id) || 0) + line.needed);
    }
    for (const line of rows) {
      if (line.skipped) continue;
      const result = line[side];
      if (errors.length || line.reasons.length) {
        line[side] = {
          ...result,
          status: 'review',
          reasons: [...result.reasons, ...line.reasons, ...errors],
        };
        continue;
      }
      if (result.status !== 'match') continue;
      const c = result.component,
        total = allocations.get(c.id);
      result.total = total;
      if (!Number.isSafeInteger(total) || total < 1) {
        result.status = 'review';
        result.reasons.push('Invalid total consumption.');
      } else if (c.stock.mode === 'exact' || c.stock.level === 'Empty') {
        const available = c.stock.mode === 'exact' ? c.stock.count : 0;
        result.status = available >= total ? 'available' : 'short';
        result.shortage = Math.max(0, total - available);
        result.reasons.push(
          `Need ${total} across all included lines; have ${available}${result.shortage ? `; short ${result.shortage}` : ''}.`,
        );
      } else {
        result.status = 'count';
        result.reasons.push(
          `Need ${total} across all included lines. Count approximate stock before planning this build.`,
        );
      }
    }
    sides[side] =
      rows.some((r) => !r.skipped) &&
      rows.every((r) => r.skipped || r[side].status === 'available');
  }
  if (!rows.some((r) => !r.skipped)) errors.push('Include at least one BOM line.');
  return { rows, errors, canBuild: sides };
}
