import { safeUrl } from './model';
import { attachmentKind } from './preview/files';
import { imageFirst } from './supplier-images';

export const RESOURCE_TYPES = [
  { kind: 'Image', label: 'Images', tone: 'image' },
  { kind: 'Datasheet', label: 'Datasheets', tone: 'datasheet' },
  { kind: 'Footprint', label: 'Footprints', tone: 'footprint' },
  { kind: 'Symbol', label: 'Symbols', tone: 'symbol' },
  { kind: 'Schematic', label: 'Schematics', tone: 'schematic' },
  { kind: '3D model', label: '3D models', tone: 'model' },
  { kind: 'CAD resources', label: 'CAD resources', tone: 'cad' },
  { kind: 'Product', label: 'Product pages', tone: 'product' },
  { kind: 'Reference', label: 'Reference links', tone: 'reference' },
  { kind: 'Other', label: 'Other files', tone: 'other' },
];
export function resourceKind(resource) {
  if (resource.kind !== 'Other' && RESOURCE_TYPES.some((t) => t.kind === resource.kind))
    return resource.kind;
  let name = resource.name || '';
  if (!name && safeUrl(resource.url)) name = new URL(resource.url).pathname;
  if (/\.pdf$/i.test(name) || resource.mime === 'application/pdf') return 'Datasheet';
  return attachmentKind(name, resource.mime, 'Other');
}
export function resourceGroups(component, lookup) {
  const files = [...new Set(component.attachmentIds)].map(lookup).filter(Boolean).sort(imageFirst);
  const links = component.links.filter((l) => safeUrl(l.url));
  return RESOURCE_TYPES.map((type) => ({
    ...type,
    files: files.filter((f) => resourceKind(f) === type.kind),
    links: links.filter((l) => resourceKind(l) === type.kind),
  })).filter((g) => g.files.length || g.links.length);
}
