import { validateComponent } from './model';

const norm = (v) =>
  String(v || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
export function componentIdentities(c) {
  return [{ supplier: c.supplier, supplierPart: c.supplierPart }, ...(c.alternateSuppliers || [])];
}
export function duplicateGroups(components) {
  const parents = new Map(components.map((c) => [c.id, c.id])),
    buckets = new Map();
  const root = (id) => {
    let r = id;
    while (parents.get(r) !== r) r = parents.get(r);
    while (parents.get(id) !== id) {
      const next = parents.get(id);
      parents.set(id, r);
      id = next;
    }
    return r;
  };
  for (const c of components) {
    const keys = [
      ...componentIdentities(c)
        .filter((i) => i.supplier && i.supplierPart)
        .map((i) => `sku:${norm(i.supplier)}:${norm(i.supplierPart)}`),
      ...(c.mpn ? [`mpn:${norm(c.mpn)}`] : []),
    ];
    for (const key of keys) {
      const previous = buckets.get(key);
      if (previous) parents.set(root(c.id), root(previous));
      else buckets.set(key, c.id);
    }
  }
  const groups = new Map();
  for (const c of components) {
    const key = root(c.id);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  return [...groups.values()]
    .filter((g) => g.length > 1)
    .sort((a, b) => a[0].name.localeCompare(b[0].name));
}
const unique = (values, key) => [...new Map(values.map((v) => [key(v), v])).values()];
export function planDuplicateMerge(components, keeperId, options = {}) {
  if (components.length < 2) throw new Error('Select at least two records to merge.');
  const keeper = components.find((c) => c.id === keeperId);
  if (!keeper) throw new Error('Choose the record to keep.');
  const others = components.filter((c) => c.id !== keeperId),
    ordered = [keeper, ...others];
  let stock = { ...keeper.stock };
  if (options.stockMode === 'sum') {
    if (components.some((c) => c.stock.mode !== 'exact'))
      throw new Error(
        'Approximate levels cannot be added. Enter a reviewed count or keep one record’s stock.',
      );
    if (!options.separateStock)
      throw new Error('Confirm these are separate physical quantities before adding them.');
    stock.count = components.reduce((n, c) => n + c.stock.count, 0);
  } else if (options.stockMode === 'count')
    stock = { ...stock, mode: 'exact', count: options.count };
  else if (options.stockMode === 'level') stock = { ...stock, mode: 'level', level: options.level };
  else if (options.stockMode !== 'keep') throw new Error('Choose how to reconcile stock.');
  const warnings = ['mpn', 'manufacturer', 'package']
    .filter((field) => new Set(components.map((c) => norm(c[field])).filter(Boolean)).size > 1)
    .map(
      (field) =>
        `Different ${field} values: ${components.map((c) => c[field] || 'not set').join(' / ')}`,
    );
  const identities = unique(
    ordered.flatMap(componentIdentities).filter((i) => i.supplier && i.supplierPart),
    (i) => `${norm(i.supplier)}:${norm(i.supplierPart)}`,
  );
  const metadata = others.flatMap((c) => [
    ...['name', 'mpn', 'manufacturer', 'description', 'package', 'category']
      .filter((k) => c[k] && c[k] !== keeper[k])
      .map((k) => ({ name: `Merged ${k}`, value: c[k], help: `From ${c.name}` })),
    ...['symbol', 'footprint']
      .filter((k) => c.kicad?.[k] && c.kicad[k] !== keeper.kicad?.[k])
      .map((k) => ({
        name: `Alternate KiCad ${k}`,
        value: c.kicad[k],
        help: `From ${c.name}; review before use.`,
      })),
  ]);
  const component = validateComponent({
    ...keeper,
    stock,
    countCheck: keeper.countCheck ? { ...keeper.countCheck, confidence: 'unverified' } : undefined,
    alternateSuppliers: identities.filter(
      (i) =>
        norm(i.supplier) !== norm(keeper.supplier) ||
        norm(i.supplierPart) !== norm(keeper.supplierPart),
    ),
    tags: unique(
      ordered.flatMap((c) => c.tags),
      norm,
    ),
    links: unique(
      ordered.flatMap((c) => c.links),
      (l) => `${l.kind}:${l.url}`,
    ),
    attachmentIds: [...new Set(ordered.flatMap((c) => c.attachmentIds))],
    kicad: {
      ...keeper.kicad,
      matches: Object.assign({}, ...ordered.toReversed().map((c) => c.kicad?.matches || {})),
    },
    attributes: unique(
      [...ordered.flatMap((c) => c.attributes), ...metadata],
      (a) => `${norm(a.name)}:${norm(a.value)}`,
    ),
    notes: ordered
      .filter((c) => c.notes)
      .map((c) => `${c === keeper ? '' : `[Merged from ${c.name}]\n`}${c.notes}`)
      .join('\n\n'),
    supplierData: Object.assign({}, ...ordered.toReversed().map((c) => c.supplierData || {})),
    mergedFrom: [
      ...new Set(
        ordered.flatMap((c) => [...(c.mergedFrom || []), ...(c.id === keeperId ? [] : [c.id])]),
      ),
    ],
  });
  return {
    component,
    warnings,
    sources: others,
    expected: components.map((c) => ({ id: c.id, revision: c.revision })),
  };
}
export function applyDuplicateMerge(db, plan, confirmed) {
  if (!confirmed) throw new Error('Review and confirm the merge first.');
  const live = new Map(db.records('component').map((c) => [c.id, c]));
  if (plan.expected.some((e) => !live.has(e.id) || live.get(e.id).revision !== e.revision))
    throw new Error('A component changed. Reopen the duplicate review before merging.');
  let saved;
  db.transaction(() => {
    saved = db.put(plan.component);
    const removed = new Set(plan.sources.map((c) => c.id));
    for (const c of plan.sources)
      db.put({ ...live.get(c.id), deleted: true, mergedInto: saved.id });
    for (const project of db.records('project')) {
      if (project.rows.some((r) => removed.has(r.componentId)))
        db.put({
          ...project,
          rows: project.rows.map((r) =>
            removed.has(r.componentId) ? { ...r, componentId: saved.id, approved: false } : r,
          ),
        });
    }
  });
  return saved;
}
