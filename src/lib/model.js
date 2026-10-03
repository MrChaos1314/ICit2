import { validateCountCheck } from './counting';
export const CATEGORIES = [
  'Microcontrollers',
  'Integrated circuits',
  'Resistors',
  'Capacitors',
  'Diodes',
  'Transistors',
  'Connectors',
  'Modules',
  'Inductors',
  'Other',
];
export const LEVELS = ['Unknown', 'Empty', 'A few', 'Low', 'Medium', 'Plenty'];
export const ATTACHMENT_KINDS = [
  'Datasheet',
  'Image',
  'Footprint',
  'Symbol',
  '3D model',
  'Schematic',
  'Other',
];
export const ATTRIBUTE_HELP = {
  'Supply voltage':
    'The voltage range that powers the part during normal operation. Stay within the recommended operating range; absolute maximum ratings are not operating targets.',
  'Clamping voltage':
    'The voltage a protection diode limits a surge to, at the stated test current. Check clamping voltage, pulse current, standoff voltage, and the protected circuit’s maximum voltage together.',
  'Standoff voltage':
    'The maximum continuous voltage a TVS diode can tolerate without significant conduction. Choose it above your circuit’s normal maximum voltage.',
  Resistance:
    'Opposition to current, in ohms (Ω). Check tolerance and power rating as well as the nominal resistance.',
  Capacitance:
    'Stored charge per volt, in farads. Check voltage rating, dielectric, tolerance, and capacitance loss under DC bias.',
  'Power rating':
    'The allowed dissipation under stated conditions. Ambient temperature, PCB copper area, and cooling affect the real limit.',
  Tolerance:
    'How far the actual value can vary from the marked nominal value, usually expressed as a percentage.',
  'Clock speed':
    'The processor or oscillator operating frequency. Check supply voltage and the datasheet conditions for the rated speed.',
  'Flash memory':
    'Nonvolatile storage for firmware. Some space may be reserved for a bootloader or settings.',
  Interface:
    'How the part communicates, for example I²C, SPI, UART, or USB. Voltage levels, timing, and pin assignments must also match.',
  'Current rating':
    'Current allowed under stated thermal and operating conditions. Continuous, peak, and pulsed ratings are different.',
};
const attrs = (...names) =>
  names.map((name) => ({ name, value: '', help: ATTRIBUTE_HELP[name] || '' }));
export const BUILTIN_PRESETS = [
  {
    id: 'mcu',
    name: 'Microcontroller',
    category: 'Microcontrollers',
    package: '',
    attributes: attrs('Supply voltage', 'Clock speed', 'Flash memory', 'Interface'),
  },
  {
    id: 'ic',
    name: 'General IC',
    category: 'Integrated circuits',
    package: '',
    attributes: attrs('Supply voltage', 'Interface'),
  },
  {
    id: 'resistor',
    name: 'SMD resistor',
    category: 'Resistors',
    package: '0603',
    attributes: attrs('Resistance', 'Tolerance', 'Power rating'),
    kicad: {
      footprint: 'Resistor_SMD:R_0603_1608Metric',
      symbol: 'Device:R',
      status: 'Suggested — verify dimensions and pinout',
    },
  },
  {
    id: 'capacitor',
    name: 'SMD capacitor',
    category: 'Capacitors',
    package: '0603',
    attributes: attrs('Capacitance', 'Supply voltage', 'Tolerance'),
    kicad: {
      footprint: 'Capacitor_SMD:C_0603_1608Metric',
      symbol: 'Device:C',
      status: 'Suggested — verify dimensions and pinout',
    },
  },
  {
    id: 'tvs',
    name: 'TVS / protection diode',
    category: 'Diodes',
    package: '',
    attributes: attrs('Standoff voltage', 'Clamping voltage', 'Power rating'),
  },
  {
    id: 'transistor',
    name: 'Transistor / MOSFET',
    category: 'Transistors',
    package: '',
    attributes: attrs('Current rating', 'Power rating'),
  },
];

export function newComponent(preset = {}) {
  return {
    id: crypto.randomUUID(),
    kind: 'component',
    name: '',
    mpn: '',
    manufacturer: '',
    supplier: '',
    supplierPart: '',
    category: preset.category || 'Integrated circuits',
    package: preset.package || '',
    description: '',
    location: '',
    tags: [],
    stock: { mode: 'level', level: 'Unknown', count: 0, lowAt: 5 },
    attributes: structuredClone(preset.attributes || []),
    links: [],
    attachmentIds: [],
    kicad: { symbol: '', footprint: '', status: 'Not checked', ...(preset.kicad || {}) },
    notes: '',
  };
}
export function revision(record, previous) {
  return {
    ...record,
    revision: crypto.randomUUID(),
    ancestors: [
      ...new Set([
        ...(previous?.ancestors || []),
        ...(previous?.revision ? [previous.revision] : []),
      ]),
    ],
    updatedAt: new Date().toISOString(),
    createdAt: previous?.createdAt || record.createdAt || new Date().toISOString(),
  };
}
export function validateComponent(c) {
  validateCountCheck(c.countCheck);
  if (!c.name?.trim() && !c.mpn?.trim())
    throw new Error('A component needs a name or manufacturer part number.');
  if (!CATEGORIES.includes(c.category)) throw new Error('Choose a component category.');
  if (!c.stock || !['exact', 'level'].includes(c.stock.mode))
    throw new Error('Choose an exact count or approximate stock level.');
  if (c.stock.mode === 'exact' && (!Number.isSafeInteger(c.stock.count) || c.stock.count < 0))
    throw new Error('Quantity must be a whole number, zero or greater.');
  if (!Number.isSafeInteger(c.stock.lowAt) || c.stock.lowAt < 0)
    throw new Error('Low-stock threshold must be a nonnegative whole number.');
  if (!LEVELS.includes(c.stock.level)) throw new Error('Choose a valid stock level.');
  if (
    !Array.isArray(c.attributes) ||
    !Array.isArray(c.links) ||
    !Array.isArray(c.attachmentIds) ||
    !Array.isArray(c.tags)
  )
    throw new Error('Invalid component structure.');
  for (const l of c.links)
    if (l.url && !safeUrl(l.url)) throw new Error('Links must be valid http:// or https:// URLs.');
  return { ...c, name: (c.name || c.mpn).trim(), mpn: c.mpn?.trim() || '' };
}
export function isLow(c) {
  return c.stock.mode === 'exact'
    ? c.stock.count <= c.stock.lowAt
    : ['Empty', 'A few', 'Low'].includes(c.stock.level);
}
export function stockLabel(c) {
  return c.stock.mode === 'exact' ? `${c.stock.count} pcs` : c.stock.level;
}
export function safeUrl(value) {
  try {
    const u = new URL(value);
    return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password ? u.href : '';
  } catch {
    return '';
  }
}
export function mergePlan(local, incoming) {
  const byId = new Map(local.map((r) => [r.id, r]));
  const updates = [],
    conflicts = [];
  for (const remote of incoming) {
    const current = byId.get(remote.id);
    if (!current) updates.push(remote);
    else if (current.revision === remote.revision) continue;
    else if (remote.ancestors?.includes(current.revision)) updates.push(remote);
    else if (!current.ancestors?.includes(remote.revision))
      conflicts.push({ local: current, incoming: remote });
  }
  return { updates, conflicts };
}
export function resolveConflict(local, incoming, choice) {
  const chosen = choice === 'incoming' ? incoming : local;
  return {
    ...chosen,
    revision: crypto.randomUUID(),
    ancestors: [
      ...new Set([
        ...(local.ancestors || []),
        ...(incoming.ancestors || []),
        local.revision,
        incoming.revision,
      ]),
    ],
    updatedAt: new Date().toISOString(),
  };
}
