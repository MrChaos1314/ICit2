import { fetchAsset } from './suppliers';
import { supplierTarget, fetchSupplierSnapshot, cachedSupplier } from './supplier-refresh';
import { applySupplierCategory } from './categories';
import { fetchSupplierImage, applySupplierImage } from './supplier-images';
import { cadIdentity, findKiCadMatches, fetchKiCadBundle, mergeCadMatches } from './kicad-matching';
import { digest } from './import-history';

const linkKey = (link) => `${link.kind}:${link.url}`;
const resourceKinds = new Set([
  'Product',
  'Image',
  'Datasheet',
  'Footprint',
  'Symbol',
  '3D model',
  'Schematic',
  'CAD resources',
]);
const loadIndex = async () => (await import('../data/kicad-index.json')).default;

export function bulkCadCandidate(component, catalog, nearest = false) {
  const candidates = findKiCadMatches(component, catalog);
  if (component.kicad?.footprint)
    return candidates.find((c) => c.reference === component.kicad.footprint);
  return candidates.find((c) => c.quality === 'exact') || (nearest ? candidates[0] : undefined);
}

async function datasheetFile(url, download, signal) {
  const asset = await download(url, { signal });
  signal.throwIfAborted();
  const data = new Uint8Array(asset.data);
  if (data.length > 20 * 1024 * 1024) throw new Error('Datasheet exceeds 20 MB.');
  if (!new TextDecoder().decode(data.slice(0, 1024)).trimStart().startsWith('%PDF-'))
    throw new Error('The datasheet link did not return a PDF. Its web link is still available.');
  const hash = await digest(data);
  return {
    id: `resource-datasheet-${hash}`,
    name: asset.name?.toLowerCase().endsWith('.pdf')
      ? asset.name
      : `Datasheet ${hash.slice(0, 12)}.pdf`,
    mime: 'application/pdf',
    kind: 'Datasheet',
    data,
  };
}

// Every network result is reconciled against the current record before saving.
export async function refreshLibraryRecords({
  kind,
  records,
  provider = 'per-part',
  options = {},
  getCurrent,
  save,
  signal,
  onProgress,
  fetchProduct,
  download = fetchAsset,
  loadCatalog = loadIndex,
}) {
  if (!['categories', 'resources'].includes(kind))
    throw new Error('Choose categories or resources.');
  const report = {
    total: records.length,
    completed: 0,
    updated: 0,
    failed: 0,
    skipped: 0,
    cancelled: false,
    results: [],
  };
  const publish = (name = '') => onProgress?.({ ...report, results: [...report.results], name });
  let catalog;
  let saveError;
  const commit = async (record, files) => {
    try {
      await save(record, files);
    } catch (e) {
      saveError = e;
      throw e;
    }
  };
  publish();
  for (const original of records) {
    if (signal.aborted) break;
    const start = getCurrent(original.id);
    if (!start) {
      report.skipped++;
      report.completed++;
      publish();
      continue;
    }
    publish(start.name);
    const issues = [];
    let status = 'skipped';
    try {
      const target = supplierTarget(start, provider);
      const currentSupplier = () => {
        const current = getCurrent(start.id);
        return current && supplierTarget(current, provider).sourceKey === target.sourceKey
          ? current
          : null;
      };
      if (kind === 'categories') {
        if (start.categoryOrigin?.mode === 'manual' && !options.replaceManual) {
          issues.push('Manually chosen category kept.');
        } else {
          if (target.error) throw new Error(target.error);
          const data = await fetchSupplierSnapshot(start, target, { signal, fetchProduct });
          signal.throwIfAborted();
          const current = currentSupplier();
          if (!current) issues.push('Component or supplier source changed; result not applied.');
          else if (!data.product?.category || data.product.category === 'Other')
            throw new Error('No recognized category found; existing category kept.');
          else {
            // Even an explicit overwrite must not replace a newer edit made during the request.
            const sameCategory =
              current.category === start.category &&
              JSON.stringify(current.categoryOrigin) === JSON.stringify(start.categoryOrigin);
            const next = applySupplierCategory(
              options.replaceManual && sameCategory
                ? { ...current, categoryOrigin: undefined }
                : current,
              data,
            );
            if (JSON.stringify(next) !== JSON.stringify(current)) {
              await commit(next, []);
              status = 'updated';
            } else issues.push('Category is already current or a newer manual choice was kept.');
          }
        }
      } else {
        let snapshot, imageResult, bundle, cadStart;
        const pdfs = [];
        if (options.images !== false || options.datasheets !== false) {
          try {
            if (target.error) throw new Error(target.error);
            snapshot = await fetchSupplierSnapshot(start, target, { signal, fetchProduct });
          } catch (e) {
            signal.throwIfAborted();
            issues.push(e.message);
          }
          signal.throwIfAborted();
          if (snapshot && currentSupplier() && options.images !== false) {
            imageResult = await fetchSupplierImage(snapshot, { signal, download });
            if (imageResult.image.error) issues.push(imageResult.image.error);
            else if (!imageResult.files.length) issues.push('No supplier image found.');
          }
          if (options.datasheets !== false) {
            const links = [...start.links, ...(snapshot?.product?.links || [])];
            const urls = [
              ...new Set(links.filter((l) => l.kind === 'Datasheet' && l.url).map((l) => l.url)),
            ];
            for (const url of urls.slice(0, 4)) {
              try {
                pdfs.push({ url, file: await datasheetFile(url, download, signal) });
              } catch (e) {
                signal.throwIfAborted();
                issues.push(e.message);
              }
            }
            if (!urls.length) issues.push('No datasheet link found.');
            if (urls.length > 4)
              issues.push('Downloaded the first four datasheets; remaining links are available.');
          }
        }
        if (options.kicad !== false) {
          cadStart = getCurrent(start.id);
          if (cadStart) {
            try {
              catalog ||= await loadCatalog();
              signal.throwIfAborted();
              const candidate = bulkCadCandidate(cadStart, catalog, options.nearest);
              if (candidate) {
                bundle = await fetchKiCadBundle(cadStart, candidate, { signal, download });
                issues.push(...bundle.warnings);
              } else
                issues.push(
                  'No exact or saved KiCad match. Review suggestions in Files & CAD, or enable nearest matches.',
                );
            } catch (e) {
              signal.throwIfAborted();
              issues.push(e.message);
            }
          }
        }
        signal.throwIfAborted();
        const current = getCurrent(start.id);
        if (current) {
          let next = current;
          const files = [];
          if (currentSupplier()) {
            const removedLinks = new Set(
              start.links
                .filter((l) => !current.links.some((c) => linkKey(c) === linkKey(l)))
                .map(linkKey),
            );
            const fetchedLinks = (snapshot?.product?.links || []).filter(
              (l) => l.url && resourceKinds.has(l.kind) && !removedLinks.has(linkKey(l)),
            );
            next = {
              ...next,
              links: [
                ...new Map(
                  [...fetchedLinks, ...current.links].map((l) => [linkKey(l), l]),
                ).values(),
              ],
            };
            const oldImage = start.supplierData?.[target.provider]?.image?.attachmentId;
            const imageRemoved =
              oldImage &&
              start.attachmentIds.includes(oldImage) &&
              !current.attachmentIds.includes(oldImage);
            if (imageResult && !imageRemoved) {
              const imageData = {
                ...(cachedSupplier(current, provider) || snapshot),
                image: imageResult.image,
              };
              const applied = applySupplierImage(next, imageData, imageResult.files);
              next = {
                ...applied.component,
                supplierData: { ...next.supplierData, [target.provider]: applied.data },
              };
              files.push(...imageResult.files);
            }
            for (const { url, file } of pdfs) {
              if (removedLinks.has(`Datasheet:${url}`)) continue;
              const old = current.resourceDownloads?.[url]?.attachmentId;
              // A file removed while downloading stays removed.
              if (old && start.attachmentIds.includes(old) && !current.attachmentIds.includes(old))
                continue;
              const usedElsewhere = Object.entries(current.resourceDownloads || {}).some(
                ([source, entry]) => source !== url && entry.attachmentId === old,
              );
              next = {
                ...next,
                attachmentIds: [
                  ...new Set([
                    ...next.attachmentIds.filter(
                      (id) =>
                        id !== old || !old?.startsWith('resource-datasheet-') || usedElsewhere,
                    ),
                    file.id,
                  ]),
                ],
                resourceDownloads: {
                  ...next.resourceDownloads,
                  [url]: { attachmentId: file.id, checkedAt: new Date().toISOString() },
                },
              };
              files.push(file);
            }
          } else issues.push('Supplier source changed; supplier resources were not applied.');
          if (bundle) {
            if (
              cadIdentity(current) === cadIdentity(cadStart) &&
              current.kicad?.footprint === cadStart.kicad?.footprint
            ) {
              next = {
                ...next,
                attachmentIds: [
                  ...new Set([...next.attachmentIds, ...bundle.files.map((f) => f.id)]),
                ],
                kicad: {
                  ...next.kicad,
                  footprint: bundle.footprint,
                  symbol: next.kicad?.symbol || bundle.symbol || '',
                  matches: mergeCadMatches(next, bundle.matches),
                },
              };
              files.push(...bundle.files);
            } else
              issues.push(
                'Part identity or footprint choice changed; KiCad files were not applied.',
              );
          }
          if (JSON.stringify(next) !== JSON.stringify(current)) {
            await commit(next, files);
            status = 'updated';
          } else if (issues.length) status = 'failed';
        } else issues.push('Component was removed; nothing saved.');
      }
    } catch (e) {
      if (signal.aborted) break;
      if (e === saveError) throw e;
      issues.push(e.message);
      status = 'failed';
    }
    report[status]++;
    report.completed++;
    report.results.push({ id: start.id, name: start.name, status, message: issues.join(' ') });
    publish();
  }
  report.cancelled = signal.aborted;
  publish();
  return report;
}
