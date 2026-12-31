import { planImport, importIndex } from './importers';

const norm = (value) =>
  String(value ?? '')
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
const header = (value) => norm(value).replace(/[\s_#.:/()\-]/g, '');
export async function digest(bytes) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        'SHA-256',
        typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes,
      ),
    ),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('');
}
export function detectedOrder(workbook) {
  const column = workbook.headers.find((h) =>
    ['ordernumber', 'orderno', 'orderid', 'ordernum', '订单号'].includes(header(h)),
  );
  const refs = [...new Set(workbook.rows.map((r) => r.values[column]?.trim()).filter(Boolean))];
  return refs.length === 1 ? refs[0] : '';
}
export async function importIdentity(bytes, workbook, rows, supplier, filename) {
  const normalized = workbook.rows.map((r) =>
    Object.entries(r.values)
      .filter(([, v]) => String(v).trim())
      .map(([k, v]) => [header(k), norm(v)])
      .sort((a, b) => a[0].localeCompare(b[0])),
  );
  const signatures = rows.map(({ component: c }) =>
    JSON.stringify(
      c.supplierPart
        ? ['sku', norm(c.supplierPart)]
        : c.mpn
          ? ['mpn', norm(c.mpn), norm(c.manufacturer)]
          : ['name', norm(c.name), norm(c.package)],
    ),
  );
  const occurrenceKeys = (values) => {
    const seen = new Map();
    return values.map((s) => {
      const n = (seen.get(s) || 0) + 1;
      seen.set(s, n);
      return `${s}:${n}`;
    });
  };
  const contents = normalized.map((r) => JSON.stringify(r));
  const items = rows.map((r, i) =>
    JSON.stringify([
      signatures[i],
      r.component.stock.mode,
      r.component.stock.mode === 'exact' ? r.component.stock.count : r.component.stock.level,
    ]),
  );
  const keys = occurrenceKeys(items);
  const sourceKeys = occurrenceKeys(await Promise.all(contents.map((value) => digest(value))));
  const [fileHash, contentHash, partsHash] = await Promise.all([
    digest(bytes),
    digest(JSON.stringify(contents.sort())),
    digest(JSON.stringify([...items].sort())),
  ]);
  return {
    filename,
    supplier,
    sheet: workbook.sheet,
    fileHash,
    contentHash,
    partsHash,
    keys,
    sourceKeys,
    bases: signatures,
    rowCount: rows.length,
  };
}
export function inspectImport(identity, orderReference, history, differentOrder = false) {
  if (!identity)
    return {
      receipts: [],
      used: new Set(),
      usedSources: new Set(),
      usedBases: new Set(),
      usedRowNumbers: new Set(),
      similar: [],
      requiresNewOrder: false,
    };
  const ref = norm(orderReference);
  const sameSupplier = (r) => norm(r.supplier) === norm(identity.supplier);
  const similar = history.filter(
    (r) =>
      !r.deleted &&
      ((r.fileHash === identity.fileHash && r.sheet === identity.sheet) ||
        r.contentHash === identity.contentHash ||
        (sameSupplier(r) && r.partsHash === identity.partsHash)),
  );
  const sameOrder = ref
    ? history.filter((r) => !r.deleted && sameSupplier(r) && norm(r.orderReference) === ref)
    : [];
  const canSeparate =
    differentOrder &&
    ref &&
    similar.every((r) => norm(r.orderReference) !== ref) &&
    !sameOrder.length;
  // A confirmed repeat purchase has its own progress, even when the file is
  // byte-for-byte identical. Also recognize partial receipts from older versions.
  const resume = sameOrder.some((r) => r.separateOrder || similar.includes(r));
  const receipts =
    canSeparate || resume
      ? sameOrder
      : [...new Map([...sameOrder, ...similar].map((r) => [r.id, r])).values()];
  return {
    receipts,
    similar,
    used: new Set(receipts.flatMap((r) => r.lineKeys)),
    usedSources: new Set(
      receipts
        .filter(
          (r) =>
            r.contentHash === identity.contentHash ||
            (r.fileHash === identity.fileHash && r.sheet === identity.sheet),
        )
        .flatMap((r) => r.sourceLineKeys || []),
    ),
    usedBases: new Set(
      sameOrder.filter((r) => r.partsHash !== identity.partsHash).flatMap((r) => r.lineBases || []),
    ),
    usedRowNumbers: new Set(
      receipts
        .filter((r) => r.fileHash === identity.fileHash && r.sheet === identity.sheet)
        .flatMap((r) => r.rowNumbers || []),
    ),
    separateOrder: Boolean(canSeparate || sameOrder.some((r) => r.separateOrder)),
    requiresNewOrder: !!(differentOrder && !canSeparate),
  };
}
export function validateImportReceipt(r) {
  if (
    typeof r.filename !== 'string' ||
    !r.filename ||
    typeof r.supplier !== 'string' ||
    !r.supplier ||
    typeof r.orderReference !== 'string' ||
    typeof r.importedAt !== 'string' ||
    !Number.isFinite(Date.parse(r.importedAt)) ||
    !Number.isSafeInteger(r.recordCount) ||
    r.recordCount < 0 ||
    !Array.isArray(r.lineKeys) ||
    !r.lineKeys.length ||
    r.lineKeys.length > 20000 ||
    r.lineKeys.some((k) => typeof k !== 'string') ||
    !['sourceLineKeys', 'lineBases', 'rowNumbers', 'componentIds'].every((k) =>
      Array.isArray(r[k]),
    ) ||
    !['import', 'registered'].includes(r.action) ||
    !['fileHash', 'contentHash', 'partsHash'].every((k) => /^[a-f0-9]{64}$/.test(r[k]))
  )
    throw new Error('Invalid import history record.');
  return r;
}
export function removeImportHistory(db, id) {
  const receipt = db.records('import', true).find((r) => r.id === id);
  if (!receipt) throw new Error('Import history record not found.');
  // Keep the deletion revision so merging an older vault cannot restore this blocker.
  // Components and their stock belong to separate records and are left untouched.
  return receipt.deleted ? receipt : db.remove(receipt);
}
export function buildInventoryImport(
  existing,
  history,
  {
    rows,
    identity,
    orderReference = '',
    differentOrder = false,
    duplicateMode = 'skip',
    acknowledgeExisting = false,
    registerOnly = false,
  },
) {
  if (!identity || identity.keys.length !== rows.length)
    throw new Error('Preview the file again before importing.');
  if (!['skip', 'add-stock', 'separate'].includes(duplicateMode))
    throw new Error('Choose how to handle matching parts.');
  let records = [];
  const check = inspectImport(identity, orderReference, history, differentOrder);
  if (check.requiresNewOrder)
    throw new Error('A different order needs a new, unique order reference.');
  const selected = rows
    .map((r, i) => ({
      ...r,
      lineKey: identity.keys[i],
      sourceLineKey: identity.sourceKeys[i],
      lineBase: identity.bases[i],
    }))
    .filter(
      (r) =>
        r.selected &&
        !r.error &&
        !check.used.has(r.lineKey) &&
        !check.usedSources.has(r.sourceLineKey) &&
        !check.usedBases.has(r.lineBase) &&
        !check.usedRowNumbers.has(r.rowNumber),
    );
  if (!selected.length)
    throw new Error('These selected order lines were already imported. Stock was not changed.');
  const index =
    !registerOnly && duplicateMode !== 'skip' && !acknowledgeExisting
      ? importIndex(existing)
      : null;
  if (index && selected.some((r) => index.has(r.component)))
    throw new Error(
      'Confirm that matching parts belong to a new purchase before adding stock or separate records.',
    );
  let applied = selected;
  if (!registerOnly) ({ records, applied } = planImport(selected, existing, duplicateMode));
  if (!applied.length)
    throw new Error(
      '“Skip duplicates” would skip every selected row. Use “Add quantities to existing stock” to import this purchase, or choose “Keep as separate records”. Stock was not changed.',
    );
  const receipt = validateImportReceipt({
    id: crypto.randomUUID(),
    kind: 'import',
    name: orderReference.trim() || identity.filename,
    ...identity,
    keys: undefined,
    sourceKeys: undefined,
    bases: undefined,
    orderReference: orderReference.trim(),
    separateOrder: check.separateOrder,
    lineKeys: applied.map((r) => r.lineKey),
    sourceLineKeys: applied.map((r) => r.sourceLineKey),
    lineBases: applied.map((r) => r.lineBase),
    rowNumbers: applied.map((r) => r.rowNumber),
    componentIds: records.map((r) => r.id),
    action: registerOnly ? 'registered' : 'import',
    duplicateMode,
    importedAt: new Date().toISOString(),
    recordCount: records.length,
  });
  return { receipt, records };
}

export function commitInventoryImport(db, { receipt, records }, generation) {
  return db.transaction(() => {
    if (generation !== db.generation)
      throw new Error(
        'Inventory changed while preparing the import. Review the rows and try again.',
      );
    records.forEach((c) => db.put(c));
    return { receipt: db.put(receipt), records };
  });
}
export function applyInventoryImport(db, request) {
  const plan = buildInventoryImport(db.records('component'), db.records('import'), request);
  return commitInventoryImport(db, plan, db.generation);
}
