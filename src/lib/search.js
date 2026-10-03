import Fuse from 'fuse.js';
export function searchComponents(records, query) {
  if (!query.trim()) return records;
  const index = new Fuse(records, {
    threshold: 0.34,
    ignoreLocation: true,
    keys: [
      { name: 'name', weight: 3 },
      { name: 'mpn', weight: 3 },
      { name: 'supplierPart', weight: 2 },
      'manufacturer',
      'description',
      'category',
      'package',
      'tags',
      'location',
      'attributes.name',
      'attributes.value',
      'notes',
      'kicad.symbol',
      'kicad.footprint',
      'alternateSuppliers.supplierPart',
    ],
  });
  return index.search(query).map((r) => r.item);
}
