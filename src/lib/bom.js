import Fuse from 'fuse.js';
import { componentIdentities } from './duplicates';
import { LEVELS } from './model';
import { readWorkbook } from './importers';

export const BOM_FIELDS = {
  references: 'References / designators',
  value: 'Value / comment / name',
  mpn: 'Manufacturer part number',
  manufacturer: 'Manufacturer',
  supplierPart: 'Supplier part number',
  supplier: 'Supplier',
  package: 'Footprint / package',
  quantity: 'Quantity per build',
  dnp: 'DNP / not fitted',
  fitted: 'Fitted / populate (inverse)',
  exclude: 'Exclude from BOM',
};
const aliases = {
  references: ['reference', 'references', 'ref', 'refs', 'refdes', 'designator', 'designators'],
  value: ['value', 'comment', 'name', 'component', 'description'],
  mpn: [
    'mpn',
    'manufacturerpartnumber',
    'manufacturerpart',
    'mfrpartnumber',
    'mfrpart',
    'manufacturerpartnumber1',
    'partnumber',
  ],
  manufacturer: ['manufacturer', 'mfr', 'brand', 'manufacturer1'],
  supplierPart: [
    'lcsc',
    'lcscpart',
    'lcscpartnumber',
    'supplierpartnumber',
    'supplierpart',
    'supplierpartnumber1',
    'digikeypartnumber',
    'mouserpartnumber',
  ],
  supplier: ['supplier', 'vendor', 'supplier1'],
  package: ['footprint', 'package', 'pattern'],
  quantity: ['quantity', 'qty', 'count', 'quantityperpcb', 'quantityperboard'],
  dnp: ['dnp', 'donotpopulate', 'donotfit', 'notfitted', 'dnf'],
  fitted: ['fitted', 'populate', 'populated'],
  exclude: ['excludefrombom', 'excludedfrombom', 'excludebom'],
};
const headerKey = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
export const partKey = (s) =>
  String(s || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
const flag = (s) => !!String(s || '').trim() && !/^(?:0|false|no|n|off)$/i.test(String(s).trim());
export function guessBomMapping(headers) {
  return Object.fromEntries(
    Object.entries(aliases).map(([field, keys]) => [
      field,
      headers.find((h) => keys.includes(headerKey(h))) || '',
    ]),
  );
}
export function referenceList(value) {
  const result = [];
  for (const token of String(value || '')
    .split(/[,;\s]+/)
    .filter(Boolean)) {
    const range = /^([A-Z]+)(\d+)(?:-|\.\.)(?:([A-Z]+))?(\d+)$/i.exec(token);
    if (range) {
      const [, prefix, first, other, last] = range;
      if (
        !Number.isSafeInteger(+first) ||
        !Number.isSafeInteger(+last) ||
        (other && prefix.toUpperCase() !== other.toUpperCase()) ||
        +last < +first ||
        +last - +first > 10000
      )
        throw new Error('Invalid or oversized reference range.');
      for (let n = +first; n <= +last; n++) result.push(`${prefix}${n}`.toUpperCase());
    } else {
      if (!/^[A-Z][\w./]*\d+[A-Z]?$/i.test(token))
        throw new Error(
          'Unrecognized references. Use comma-separated designators such as U1, U2 or R1-R3.',
        );
      result.push(token.toUpperCase());
    }
    if (result.length > 10000)
      throw new Error('At most 10,000 designators per line are supported.');
  }
  return result;
}
export function readBom(bytes, name, sheet, headerRow) {
  if (/\.xml$/i.test(name)) {
    const text = new TextDecoder().decode(bytes);
    if (/<!DOCTYPE|<!ENTITY/i.test(text))
      throw new Error(
        'XML with document types or entities is not supported. Export a plain KiCad XML netlist or CSV BOM.',
      );
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror') || doc.documentElement.tagName !== 'export')
      throw new Error('Expected a KiCad XML netlist with an <export> root.');
    const components = [...doc.querySelectorAll('components > comp')];
    if (!components.length) throw new Error('No components found in this KiCad XML file.');
    if (components.length > 2000) throw new Error('Import at most 2,000 BOM lines at a time.');
    const headers = new Set([
      'Reference',
      'Value',
      'Footprint',
      'Quantity',
      'DNP',
      'Exclude from BOM',
    ]);
    const rows = components.map((c, i) => {
      const values = Object.fromEntries(
        [...c.querySelectorAll('fields > field')].map((f) => [
          f.getAttribute('name'),
          f.textContent || '',
        ]),
      );
      const properties = [...c.querySelectorAll('property')].map((p) => p.getAttribute('name'));
      Object.assign(values, {
        Reference: c.getAttribute('ref') || '',
        Value: c.querySelector('value')?.textContent || '',
        Footprint: c.querySelector('footprint')?.textContent || '',
        Quantity: '1',
        DNP: properties.includes('dnp') ? 'DNP' : values.DNP || '',
        'Exclude from BOM': properties.includes('exclude_from_bom') ? 'yes' : '',
      });
      Object.keys(values).forEach((k) => headers.add(k));
      return { rowNumber: i + 1, values };
    });
    return {
      sheets: ['KiCad XML'],
      sheet: 'KiCad XML',
      headers: [...headers],
      rows,
      headerRow: 0,
      mapping: guessBomMapping([...headers]),
      xml: true,
    };
  }
  const result = readWorkbook(bytes, sheet, headerRow, guessBomMapping);
  if (result.rows.length > 2000) throw new Error('Import at most 2,000 BOM lines at a time.');
  return result;
}
export function mapBomRows(rows, mapping) {
  return rows.map((row) => {
    const get = (field) => String(row.values[mapping[field]] || '').trim();
    const output = Object.fromEntries(Object.keys(BOM_FIELDS).map((k) => [k, get(k)]));
    const excluded =
      flag(get('dnp')) ||
      flag(get('exclude')) ||
      /^(?:0|false|no|not fitted|not populated)$/i.test(get('fitted'));
    let quantity = get('quantity');
    if (!quantity && !mapping.quantity) {
      try {
        const refs = referenceList(get('references'));
        if (refs.length) quantity = String(refs.length);
      } catch {
        /* error is displayed during review */
      }
    }
    const source = headerKey(mapping.supplierPart);
    output.supplier ||= source.includes('lcsc')
      ? 'LCSC'
      : source.includes('digikey')
        ? 'DigiKey'
        : source.includes('mouser')
          ? 'Mouser'
          : '';
    return {
      ...output,
      id: crypto.randomUUID(),
      rowNumber: row.rowNumber,
      quantity,
      dnp: excluded,
      skip: excluded,
      componentId: '',
      approved: false,
    };
  });
}
function packageFamily(value) {
  const s = partKey(value);
  return (
    s.match(/(?:^|[_:])(01005|0201|0402|0603|0805|1206|1210|2010|2512)(?:_|$)/)?.[1] ||
    s
      .match(/(?:^|[_:])(SOIC|SOP|TSSOP|MSOP|SSOP|QFN|LQFP|TQFP|DIP|SOT)[-_]?(\d+)/)
      ?.slice(1)
      .join('') ||
    ''
  );
}
export function supplierMatch(row, component) {
  const part = partKey(row.supplierPart),
    supplier = partKey(row.supplier);
  if (!part) return { sameSku: false, exactSku: false };
  const matches = componentIdentities(component).filter((i) => partKey(i.supplierPart) === part);
  const exactSku = !!supplier && matches.some((i) => partKey(i.supplier) === supplier);
  return {
    sameSku: matches.length > 0,
    exactSku,
    warning: exactSku
      ? ''
      : matches.length
        ? 'Supplier identity is missing or differs.'
        : 'Supplier part number differs or is missing.',
  };
}
export function candidateFor(row, component) {
  const exactMpn = !!row.mpn && partKey(row.mpn) === partKey(component.mpn);
  const { sameSku, exactSku, warning } = supplierMatch(row, component);
  const exactName =
    !!row.value && [component.name, component.mpn].some((v) => partKey(v) === partKey(row.value));
  const warnings = [];
  if (row.mpn && !exactMpn)
    warnings.push(
      component.mpn
        ? `MPN differs: BOM ${row.mpn}; inventory ${component.mpn}.`
        : 'Inventory has no manufacturer part number to verify.',
    );
  if (warning) warnings.push(warning);
  if (row.manufacturer && partKey(row.manufacturer) !== partKey(component.manufacturer))
    warnings.push('Manufacturer differs or is missing; verify the part.');
  const requested = partKey(row.package),
    known = [component.package, component.kicad?.footprint].map(partKey).filter(Boolean);
  if (requested && !known.includes(requested)) {
    const family = packageFamily(row.package);
    if (family && known.some((k) => packageFamily(k) === family || k === family))
      warnings.push('Package family matches, but footprint dimensions and pinout need checking.');
    else
      warnings.push(
        known.length
          ? `Possible package mismatch: BOM ${row.package}; inventory ${component.package || component.kicad?.footprint}.`
          : 'No inventory package/footprint is recorded.',
      );
  }
  if (!exactMpn && !exactSku)
    warnings.push(
      'Suggested text/value match only. Confirm ratings, package, and pinout before using it.',
    );
  return {
    component,
    exact: exactMpn || exactSku,
    score: exactMpn ? 100 : exactSku ? 98 : sameSku ? 90 : exactName ? 85 : 0,
    reason: exactMpn
      ? 'Exact manufacturer part number'
      : exactSku
        ? 'Exact supplier part number'
        : sameSku
          ? 'Supplier number; verify supplier'
          : exactName
            ? 'Exact name / value'
            : 'Similar name, number, or attributes',
    warnings,
  };
}
export function createBomMatcher(components) {
  const byKey = new Map();
  for (const c of components)
    for (const v of [c.mpn, c.name, ...componentIdentities(c).map((i) => i.supplierPart)])
      if (v) {
        const key = partKey(v);
        if (!byKey.has(key)) byKey.set(key, new Map());
        byKey.get(key).set(c.id, c);
      }
  const fuse = new Fuse(components, {
    threshold: 0.42,
    ignoreLocation: true,
    includeScore: true,
    keys: [
      'mpn',
      'supplierPart',
      'name',
      'description',
      'attributes.value',
      'package',
      'kicad.footprint',
    ],
  });
  const search = (query) => fuse.search(query, { limit: 8 }).map((r) => r.item);
  const candidates = (row) => {
    const exact = new Map();
    for (const v of [row.mpn, row.supplierPart, row.value])
      for (const [id, c] of byKey.get(partKey(v)) || []) exact.set(id, c);
    const fuzzy = new Map();
    if (!exact.size)
      for (const value of [row.mpn, row.supplierPart, row.value].filter(Boolean)) {
        for (const result of fuse.search(value, { limit: 8 })) {
          if (!fuzzy.has(result.item.id) || result.score < fuzzy.get(result.item.id).score)
            fuzzy.set(result.item.id, result);
        }
      }
    const pool = exact.size
      ? [...exact.values()]
      : [...fuzzy.values()]
          .sort((a, b) => a.score - b.score)
          .slice(0, 8)
          .map((r) => r.item);
    return pool.map((c) => candidateFor(row, c)).sort((a, b) => b.score - a.score);
  };
  return {
    candidates,
    search,
    select(row) {
      const list = candidates(row);
      const strong = list.filter((c) => c.exact);
      return strong.length === 1 && !strong[0].warnings.length ? strong[0].component.id : '';
    },
  };
}
export function validateBomRecord(record) {
  if (typeof record.name !== 'string' || !record.name.trim())
    throw new Error('Give this project/build a name.');
  if (record.kind === 'project' && (!Array.isArray(record.rows) || record.rows.length > 2000))
    throw new Error('Invalid BOM project rows.');
  if (record.kind === 'project') {
    const ids = new Set();
    for (const row of record.rows) {
      if (
        !row ||
        typeof row.id !== 'string' ||
        !row.id ||
        ids.has(row.id) ||
        typeof row.references !== 'string' ||
        typeof row.value !== 'string' ||
        typeof row.quantity !== 'string' ||
        typeof row.componentId !== 'string' ||
        typeof row.skip !== 'boolean'
      )
        throw new Error('Invalid BOM project line.');
      ids.add(row.id);
    }
  }
  if (record.kind === 'build') {
    if (
      !Array.isArray(record.lines) ||
      !record.lines.length ||
      !Array.isArray(record.skippedRows) ||
      !Number.isSafeInteger(record.boards) ||
      record.boards < 1 ||
      typeof record.occurredAt !== 'string'
    )
      throw new Error('Invalid BOM build history.');
    for (const line of record.lines)
      if (
        !line ||
        !line.componentId ||
        !Number.isSafeInteger(line.quantity) ||
        line.quantity < 1 ||
        !Array.isArray(line.rows) ||
        !line.beforeStock ||
        !line.afterStock
      )
        throw new Error('Invalid BOM deduction receipt.');
  }
  return record;
}
export function reviewBom(project, components, boards, adjustments = {}) {
  const errors = [],
    warnings = [],
    allocations = new Map(),
    references = new Map();
  const byId = new Map(components.map((c) => [c.id, c]));
  const boardCount = Number(boards);
  if (!Number.isSafeInteger(boardCount) || boardCount < 1)
    errors.push('Build quantity must be a positive whole number.');
  if (!project.name?.trim()) errors.push('Give the project a name.');
  const reviewedRows = project.rows.map((row) => {
    const rowErrors = [],
      rowWarnings = [];
    if (row.skip) return { row, errors: [], warnings: [], skipped: true };
    const quantity = Number(row.quantity),
      needed = quantity * boardCount;
    if (
      !/^\d+$/.test(String(row.quantity).trim()) ||
      !Number.isSafeInteger(quantity) ||
      quantity <= 0 ||
      !Number.isSafeInteger(needed)
    )
      rowErrors.push('Quantity must be a positive whole number within the supported range.');
    let refs = [];
    try {
      refs = referenceList(row.references);
    } catch (e) {
      rowErrors.push(e.message);
    }
    for (const ref of refs) {
      if (references.has(ref))
        rowErrors.push(`Reference ${ref} is repeated in included BOM lines.`);
      references.set(ref, row.id);
    }
    if (refs.length && refs.length !== quantity)
      rowWarnings.push(
        `Quantity ${quantity} differs from ${refs.length} designators. Check whether the export already includes a production multiplier.`,
      );
    if (row.dnp)
      rowWarnings.push('This line is marked DNP / excluded, but you chose to include it.');
    const c = byId.get(row.componentId);
    if (!c) rowErrors.push('Choose an inventory component or explicitly exclude this line.');
    else {
      rowWarnings.push(...candidateFor(row, c).warnings);
      if (rowWarnings.length && !row.approved)
        rowErrors.push('Confirm this match and its warnings, or choose another part.');
      const allocation = allocations.get(c.id) || { component: c, quantity: 0, rows: [] };
      allocation.quantity += needed;
      allocation.rows.push({
        rowId: row.id,
        references: row.references,
        value: row.value,
        quantity: needed,
        warnings: rowWarnings,
      });
      allocations.set(c.id, allocation);
    }
    errors.push(...rowErrors.map((e) => `Line ${row.rowNumber}: ${e}`));
    warnings.push(...rowWarnings.map((e) => `Line ${row.rowNumber}: ${e}`));
    return { row, component: c, needed, errors: rowErrors, warnings: rowWarnings };
  });
  const deductions = [...allocations.values()].map((a) => {
    const c = a.component,
      adjustment = adjustments[c.id],
      problems = [],
      notes = [];
    let after = { ...c.stock };
    if (!Number.isSafeInteger(a.quantity) || a.quantity <= 0)
      problems.push('Invalid total consumption.');
    if (c.stock.mode === 'exact') {
      if (c.stock.count < a.quantity)
        problems.push(
          `Insufficient stock: need ${a.quantity}, have ${c.stock.count} (short ${a.quantity - c.stock.count}).`,
        );
      after.count = c.stock.count - a.quantity;
    } else if (adjustment?.mode === 'count') {
      const count = Number(adjustment.count);
      if (String(adjustment.count).trim() === '' || !Number.isSafeInteger(count) || count < 0)
        problems.push('Enter a verified current whole-number count.');
      else if (count < a.quantity)
        problems.push(`Verified count is insufficient: need ${a.quantity}, counted ${count}.`);
      after = { ...after, mode: 'exact', count: count - a.quantity };
      notes.push(`Recounted approximate stock as ${adjustment.count} pieces before this build.`);
    } else if (adjustment?.mode === 'level') {
      if (c.stock.level === 'Empty')
        problems.push('Stock is marked Empty. Count the physical stock before consuming it.');
      if (!LEVELS.includes(adjustment.level) || !adjustment.checked)
        problems.push(
          `Verify you have at least ${a.quantity} pieces and select the remaining level.`,
        );
      after = { ...after, level: adjustment.level };
      notes.push(
        `Approximate stock: recorded ${a.quantity} pieces used; remaining level is chosen manually.`,
      );
    } else
      problems.push(
        'Stock is approximate. Enter a verified count or explicitly set the remaining level.',
      );
    if (after.mode === 'exact' && after.count >= 0 && after.count <= after.lowAt)
      notes.push(`Remaining stock will be low (${after.count} pieces).`);
    errors.push(...problems.map((p) => `${c.name}: ${p}`));
    warnings.push(...notes.map((p) => `${c.name}: ${p}`));
    return {
      componentId: c.id,
      componentName: c.name,
      expectedRevision: c.revision,
      quantity: a.quantity,
      beforeStock: { ...c.stock },
      afterStock: after,
      rows: a.rows,
      errors: problems,
      warnings: notes,
    };
  });
  if (!deductions.length) errors.push('Include at least one matched BOM line.');
  return {
    boards: boardCount,
    rows: reviewedRows,
    deductions,
    errors,
    warnings,
    skippedRows: project.rows
      .filter((r) => r.skip)
      .map((r) => ({
        references: r.references,
        value: r.value,
        rowNumber: r.rowNumber,
        dnp: r.dnp,
      })),
  };
}
export function applyBomBuild(db, project, plan, buildId) {
  if (!buildId || plan.errors.length || !plan.deductions.length)
    throw new Error('Resolve all BOM errors before deducting stock.');
  validateBomRecord(project);
  if (db.records('build', true).some((r) => r.id === buildId))
    throw new Error('This build was already applied. Start a new build to consume again.');
  const current = new Map(db.records('component').map((c) => [c.id, c]));
  const savedProject = db.records('project', true).find((p) => p.id === project.id);
  if ((savedProject?.revision || '') !== (project.revision || ''))
    throw new Error('The project changed. Reopen it and review the BOM again.');
  for (const d of plan.deductions)
    if (current.get(d.componentId)?.revision !== d.expectedRevision)
      throw new Error(
        `${d.componentName} changed since preview. Go back and review current stock.`,
      );
  const run = {
    id: buildId,
    kind: 'build',
    name: `${project.name} · ${plan.boards} build${plan.boards === 1 ? '' : 's'}`,
    projectId: project.id,
    projectName: project.name,
    sourceName: project.sourceName,
    boards: plan.boards,
    lines: plan.deductions.map(({ expectedRevision, errors, ...d }) => d),
    skippedRows: plan.skippedRows,
    occurredAt: new Date().toISOString(),
  };
  let saved, receipt;
  db.transaction(() => {
    for (const d of plan.deductions) db.put({ ...current.get(d.componentId), stock: d.afterStock });
    saved = db.put(project);
    receipt = db.put(run);
  });
  return { project: saved, receipt };
}
