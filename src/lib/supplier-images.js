import { fetchAsset } from './suppliers';

export const isSupplierImage = (id) => id.startsWith('supplier-image-');
export const imageFirst = (a, b) => Number(isSupplierImage(a.id)) - Number(isSupplierImage(b.id));

// Inspect bytes: supplier CDNs sometimes return HTML or generic content types.
export function rasterType(data) {
  const text = (start, end) => String.fromCharCode(...data.slice(start, end));
  if (data.length < 12) return '';
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => data[i] === n)) return 'png';
  if (data[0] === 255 && data[1] === 216 && data[2] === 255) return 'jpeg';
  if (/^GIF8[79]a$/.test(text(0, 6))) return 'gif';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'webp';
  if (text(4, 8) === 'ftyp') {
    const size = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(0);
    if (size >= 16 && size <= data.length && size <= 256) {
      for (let i = 8; i < size; i += 4)
        if (i !== 12 && ['avif', 'avis'].includes(text(i, i + 4))) return 'avif';
    }
  }
  return '';
}

export async function fetchSupplierImage(data, { signal, download = fetchAsset } = {}) {
  const url = data.product?.links?.find((l) => l.kind === 'Image')?.url;
  const attemptedAt = new Date().toISOString();
  if (!url) return { image: { status: 'missing', attemptedAt, error: '' }, files: [] };
  try {
    signal?.throwIfAborted();
    const asset = await download(url, { signal });
    signal?.throwIfAborted();
    const bytes = new Uint8Array(asset.data);
    if (bytes.length > 20 * 1024 * 1024) throw new Error('Image exceeds 20 MB.');
    const type = rasterType(bytes);
    if (!type)
      throw new Error('The download is not a supported PNG, JPEG, WebP, GIF, or AVIF image.');
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(new Blob([bytes], { type: `image/${type}` }));
        bitmap.close();
      } catch {
        throw new Error('The downloaded image could not be opened.');
      }
    }
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    signal?.throwIfAborted();
    const id = `supplier-image-${Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('')}`;
    // Content IDs reuse unchanged pictures across refreshes and different parts.
    const file = {
      id,
      name: `Product image ${id.slice(-12)}.${type}`,
      mime: `image/${type}`,
      kind: 'Image',
      data: bytes,
    };
    return {
      image: {
        url,
        attachmentId: id,
        status: 'downloaded',
        checkedAt: attemptedAt,
        attemptedAt,
        error: '',
      },
      files: [file],
    };
  } catch (e) {
    if (signal?.aborted) throw e;
    return { image: { url, status: 'failed', attemptedAt, error: e.message }, files: [] };
  }
}

export function applySupplierImage(component, data, files) {
  const old = component.supplierData?.[data.provider]?.image;
  if (!files.length) {
    return { component, data: { ...data, image: { ...old, ...data.image } } };
  }
  const usedElsewhere = Object.entries(component.supplierData || {}).some(
    ([provider, snapshot]) =>
      provider !== data.provider && snapshot.image?.attachmentId === old?.attachmentId,
  );
  return {
    component: {
      ...component,
      attachmentIds: [
        ...new Set([
          ...component.attachmentIds.filter(
            (id) => id !== old?.attachmentId || !isSupplierImage(id) || usedElsewhere,
          ),
          ...files.map((f) => f.id),
        ]),
      ],
    },
    data,
  };
}

// An editor may remain open during refresh. Keep new pictures without undoing explicit removals.
export function preserveRefreshedImages(draft, initial, current, removed = []) {
  if (!current) return draft;
  return {
    ...draft,
    attachmentIds: [
      ...new Set([
        ...draft.attachmentIds.filter(
          (id) => !isSupplierImage(id) || current.attachmentIds.includes(id),
        ),
        ...current.attachmentIds.filter(
          (id) => isSupplierImage(id) && !initial.attachmentIds.includes(id),
        ),
      ]),
    ].filter((id) => !removed.includes(id)),
  };
}

export function reconcileImageReferences(component) {
  return {
    ...component,
    supplierData: Object.fromEntries(
      Object.entries(component.supplierData || {}).map(([provider, data]) => [
        provider,
        data.image?.attachmentId && !component.attachmentIds.includes(data.image.attachmentId)
          ? { ...data, image: { ...data.image, attachmentId: null } }
          : data,
      ]),
    ),
  };
}
