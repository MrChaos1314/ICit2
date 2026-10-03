import { imageFirst } from '../supplier-images';

export function previewType(file) {
  const ext = file.name?.split('.').pop().toLowerCase();
  if (
    ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'svg'].includes(ext) ||
    /^image\/(png|jpeg|webp|gif|avif|bmp|svg\+xml)$/.test(file.mime)
  )
    return 'image';
  if (ext === 'pdf' || file.mime === 'application/pdf') return 'pdf';
  if (['kicad_mod', 'kicad_sym', 'kicad_sch'].includes(ext)) return 'kicad';
  if (['stl', 'obj', 'step', 'stp', 'iges', 'igs', 'brep'].includes(ext)) return 'model';
  return 'unsupported';
}
export function attachmentKind(name, mime, fallback = 'Other') {
  const type = previewType({ name, mime });
  if (type === 'image')
    return ['Schematic', 'Footprint', 'Symbol'].includes(fallback) ? fallback : 'Image';
  if (type === 'model') return '3D model';
  if (/\.kicad_mod$/i.test(name)) return 'Footprint';
  if (/\.kicad_sym$/i.test(name)) return 'Symbol';
  if (/\.(kicad_sch|sch|schdoc)$/i.test(name)) return 'Schematic';
  return fallback;
}
export function mediaFiles(files) {
  const order = { image: 0, kicad: 1, pdf: 2, model: 3, unsupported: 4 };
  return [...files].sort(
    (a, b) => order[previewType(a)] - order[previewType(b)] || imageFirst(a, b),
  );
}
