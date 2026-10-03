import { fetchSupplier, supplierFor } from './suppliers';
import { applySupplierCategory } from './categories';
import { applySupplierImage, fetchSupplierImage } from './supplier-images';

export const PROVIDERS = ['LCSC', 'Mouser', 'DigiKey'];
export const REFRESH_PREFS_KEY = 'icit2-supplier-refresh';
export function readRefreshPreferences(storage = localStorage) {
  try {
    const p = JSON.parse(storage.getItem(REFRESH_PREFS_KEY) || '{}');
    return {
      onOpen: p.onOpen === true,
      provider: PROVIDERS.includes(p.provider) ? p.provider : 'per-part',
    };
  } catch {
    return { onOpen: false, provider: 'per-part' };
  }
}
const key = (value) =>
  String(value || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
export function supplierTarget(component, choice = 'per-part') {
  const links = component.links.filter((l) => l.kind === 'Product' && supplierFor(l.url));
  const provider =
    choice === 'per-part'
      ? PROVIDERS.includes(component.supplier)
        ? component.supplier
        : supplierFor(links[0]?.url)
      : choice;
  if (!PROVIDERS.includes(provider))
    return { provider: '', error: 'Choose a supplier or add a supplier product link.' };
  const sku = component.supplier === provider ? component.supplierPart : '';
  const url =
    provider === 'LCSC' && /^C\d+$/i.test(sku)
      ? `https://www.lcsc.com/product-detail/${sku.toUpperCase()}.html`
      : links.find((l) => supplierFor(l.url) === provider)?.url;
  if (!url)
    return {
      provider,
      error: `Add a ${provider} product link${provider === 'LCSC' ? ' or LCSC part number' : ''}.`,
    };
  return { provider, url, sourceKey: JSON.stringify([url, key(component.mpn), key(sku)]) };
}
export function cachedSupplier(component, choice = 'per-part') {
  const target = supplierTarget(component, choice);
  const cached = component.supplierData?.[target.provider];
  if (!cached || target.error || (cached.sourceKey && cached.sourceKey !== target.sourceKey))
    return null;
  // Imported drafts initially have no sourceKey; validate their identity before displaying.
  if (
    !cached.sourceKey &&
    ((component.mpn && key(component.mpn) !== key(cached.product?.mpn)) ||
      (component.supplier === target.provider &&
        component.supplierPart &&
        key(component.supplierPart) !== key(cached.partNumber)))
  )
    return null;
  return cached;
}
export async function fetchSupplierSnapshot(
  component,
  target,
  { signal, fetchProduct = fetchSupplier } = {},
) {
  const { component: fetched } = await fetchProduct(target.url, { signal });
  const sameSupplier = component.supplier === target.provider;
  const identifiers = ['mpn', ...(sameSupplier ? ['supplierPart'] : [])].filter(
    (field) => component[field] && fetched[field],
  );
  if (
    fetched.supplier !== target.provider ||
    !identifiers.length ||
    identifiers.some((field) => key(component[field]) !== key(fetched[field]))
  )
    throw new Error(
      'Fetched part number does not match this component. Previous supplier data was kept.',
    );
  return { ...fetched.supplierData[target.provider], sourceKey: target.sourceKey };
}
// Read current records again after each request so a refresh cannot overwrite a stock edit.
export async function refreshSupplierRecords({
  records,
  provider,
  getCurrent,
  save,
  signal,
  onProgress,
  fetchProduct,
  downloadImage,
}) {
  const report = {
    total: records.length,
    completed: 0,
    updated: 0,
    failed: 0,
    skipped: 0,
    cancelled: false,
  };
  const publish = (name) => onProgress?.({ ...report, name });
  publish('');
  for (const original of records) {
    if (signal.aborted) break;
    const target = supplierTarget(original, provider);
    publish(original.name);
    if (target.error) {
      report.skipped++;
      report.completed++;
      publish(original.name);
      continue;
    }
    let snapshot,
      files = [];
    try {
      snapshot = await fetchSupplierSnapshot(original, target, { signal, fetchProduct });
      if (signal.aborted) break;
      const beforeImage = getCurrent(original.id);
      if (!beforeImage || supplierTarget(beforeImage, provider).sourceKey !== target.sourceKey) {
        report.skipped++;
        report.completed++;
        publish(original.name);
        continue;
      }
      const result = await fetchSupplierImage(snapshot, { signal, download: downloadImage });
      snapshot.image = result.image;
      files = result.files;
    } catch (error) {
      if (signal.aborted) break;
      snapshot = { error: error.message, attemptedAt: new Date().toISOString() };
    }
    if (signal.aborted) break;
    const current = getCurrent(original.id);
    if (!current || supplierTarget(current, provider).sourceKey !== target.sourceKey)
      report.skipped++;
    else {
      let data = snapshot.error
        ? {
            ...cachedSupplier(current, provider),
            provider: target.provider,
            url: target.url,
            sourceKey: target.sourceKey,
            ...snapshot,
          }
        : snapshot;
      let withImage = current;
      if (!snapshot.error)
        ({ component: withImage, data } = applySupplierImage(current, data, files));
      await save(
        {
          ...applySupplierCategory(withImage, data),
          supplierData: { ...current.supplierData, [target.provider]: data },
        },
        files,
      );
      if (snapshot.error) report.failed++;
      else report.updated++;
    }
    report.completed++;
    publish(original.name);
  }
  report.cancelled = signal.aborted;
  publish('');
  return report;
}
