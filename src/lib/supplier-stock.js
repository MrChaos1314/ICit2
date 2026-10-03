const text = (value) =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
const availabilityNames = {
  instock: 'In stock',
  outofstock: 'Out of stock',
  limitedavailability: 'Limited availability',
  backorder: 'Backorder',
  preorder: 'Preorder',
  presale: 'Presale',
  discontinued: 'Discontinued',
  soldout: 'Sold out',
  onlineonly: 'Online only',
  instoreonly: 'In-store only',
};
export function parseAvailability(value) {
  const raw = text(typeof value === 'object' ? value?.['@id'] || value?.name : value);
  const key = raw
    .split('/')
    .at(-1)
    .replace(/[\s_-]/g, '')
    .toLowerCase();
  return availabilityNames[key] || 'Unknown';
}
export function parseSupplierQuantity(value) {
  if (value && typeof value === 'object') value = value.value;
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? value : null;
  const raw = text(value)
    .replace(/\s*(?:pcs?\.?|pieces?|units?)$/i, '')
    .trim();
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?: \d{3})+)$/.test(raw)) return null;
  const n = Number(raw.replace(/[, ]/g, ''));
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}
// Use product-scoped offer metadata and explicitly labelled stock fields, never page-wide numbers.
export function extractSupplierStock(product, properties, doc) {
  const offers = [product.offers || []]
    .flat()
    .flatMap((offer) => (offer?.offers ? [offer.offers].flat() : [offer]))
    .filter(Boolean);
  const quantities = offers.map((o) => parseSupplierQuantity(o.inventoryLevel));
  const statuses = offers.map((o) => parseAvailability(o.availability));
  let quantity =
    quantities.length && quantities.every((q) => q !== null && q === quantities[0])
      ? quantities[0]
      : null;
  let availability =
    statuses.length && statuses.every((s) => s === statuses[0]) ? statuses[0] : 'Unknown';
  const notes = [];
  if (offers.length > 1 && (new Set(quantities).size > 1 || new Set(statuses).size > 1))
    notes.push('The page lists differing offers; their quantities are not combined.');
  if (offers.length <= 1) {
    const stockFields = properties.filter(([name]) =>
      /^(?:quantity available|available quantity|in stock|stock|stock quantity|inventory|inventory level)$/i.test(
        name,
      ),
    );
    const reported = [
      ...new Set(stockFields.map(([, v]) => parseSupplierQuantity(v)).filter((v) => v !== null)),
    ];
    if (quantity === null && reported.length === 1) quantity = reported[0];
    if (availability === 'Unknown')
      availability = parseAvailability(
        properties.find(([name]) => /^availability$/i.test(name))?.[1],
      );
    const scope = doc.querySelector('[itemtype$="/Product"]') || doc;
    const availabilityElement = scope.querySelector('[itemprop="availability"]');
    if (availability === 'Unknown' && availabilityElement)
      availability = parseAvailability(
        availabilityElement.getAttribute('href') ||
          availabilityElement.getAttribute('content') ||
          availabilityElement.textContent,
      );
    const quantityElement = scope.querySelector('[itemprop="inventoryLevel"]');
    if (quantity === null && quantityElement)
      quantity = parseSupplierQuantity(
        quantityElement.getAttribute('content') ||
          quantityElement.querySelector('[itemprop="value"]')?.getAttribute('content') ||
          quantityElement.textContent,
      );
  }
  if (availability === 'Unknown' && quantity !== null)
    availability = quantity > 0 ? 'In stock' : 'Out of stock';
  if (quantity === null) notes.push('An unambiguous supplier quantity was not reported.');
  return { availability, quantity, notes };
}
export function supplierStockLabel(data) {
  if (!data?.checkedAt) return 'Not checked';
  return `${data.availability || 'Unknown'} · ${data.quantity == null ? 'quantity not reported' : `${data.quantity.toLocaleString()} available`}`;
}
