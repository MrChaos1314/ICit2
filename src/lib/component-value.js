import { inferCategory } from './categories';

const TYPES = {
  Resistors: { label: 'Resistance', units: '[pnumkKMGTµμ]?(?:Ω|Ω|[Oo]hms?)' },
  Capacitors: { label: 'Capacitance', units: '[pnumkMµμ]?[Ff]' },
  Inductors: { label: 'Inductance', units: '[pnumkMµμ]?[Hh]' },
};
const text = (value) => String(value ?? '').trim();
const available = (value) =>
  value && !/^(?:[-—–]+|n\/?a|unknown|not (?:set|specified))$/i.test(value);
const number = '(?:\\d+(?:[.,]\\d+)*|[.,]\\d+)';
const unitLabel = (unit) =>
  unit
    .replace(/\s/g, '')
    .replace(/ohms?|Ω/gi, 'Ω')
    .replace(/^[uμ]/, 'µ')
    .replace(/[fh]$/, (s) => s.toUpperCase());

function attributeValue(attribute) {
  const value = text(attribute.value);
  const unit = attribute.name.match(/\(([^()]+)\)\s*$/)?.[1]?.trim();
  // Preserve entered values; add units only when the attribute header explicitly provides them.
  return unit && new RegExp(`^${number}$`).test(value) ? `${value} ${unitLabel(unit)}` : value;
}

export function componentValue(component) {
  const attributes = (component.attributes || []).filter((a) => available(text(a.value)));
  const canInfer = !component.category || component.category === 'Other';
  const descriptive = [component.name, component.description].filter(Boolean).join(' ');
  let type = TYPES[component.category] || (canInfer && TYPES[inferCategory(descriptive)]);
  const matches = (a, t) =>
    new RegExp(`^(?:nominal\\s+)?${t.label}(?:\\s+value)?(?:\\s*\\(${t.units}\\))?$`, 'i').test(
      text(a.name),
    );
  if (!type && canInfer) {
    const candidates = Object.values(TYPES).filter((t) => attributes.some((a) => matches(a, t)));
    if (candidates.length === 1) type = candidates[0];
  }
  const attribute =
    type &&
    (attributes.find((a) => text(a.name).toLowerCase() === type.label.toLowerCase()) ||
      attributes.find((a) => matches(a, type)));
  const explicit =
    attribute || attributes.find((a) => /^value(?:\s*\([^()]+\))?$/i.test(text(a.name)));
  if (explicit)
    return {
      value: attributeValue(explicit),
      label: type?.label || 'Value',
      source: 'attribute',
    };
  if (!type) return null;

  // Only read explicit units from saved names/descriptions. Do not decode manufacturer part numbers
  // or mistake an inductor's DC resistance for its inductance.
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}_.])(${number})\\s*(${type.units})(?![\\p{L}\\p{N}])`,
    'gu',
  );
  const values = new Set();
  for (const match of descriptive.matchAll(pattern)) {
    // A range such as "10–20 kΩ" does not specify one nominal value.
    if (/(?:\d\s*[-–—/]|\bto)\s*$/i.test(descriptive.slice(0, match.index))) return null;
    values.add(`${match[1]} ${unitLabel(match[2])}`);
  }
  if (values.size !== 1) return null;
  return { value: [...values][0], label: type.label, source: 'description' };
}
