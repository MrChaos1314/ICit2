import { describe, it, expect } from 'vitest';
import { componentValue } from '../src/lib/component-value';

describe('component values in the inventory', () => {
  it.each([
    ['Resistors', '100mW 47kΩ 75V Thick Film Resistor ±1% 0603', '47 kΩ', 'Resistance'],
    ['Capacitors', '220nF ±10% 50V Ceramic Capacitor X7R 0603', '220 nF', 'Capacitance'],
    ['Inductors', '700mA 82uH ±20% 975mΩ Shielded Inductor', '82 µH', 'Inductance'],
    ['Other', '500mΩ ±1% 200mW Thick Film Resistor', '500 mΩ', 'Resistance'],
    ['Other', '4.7μF ±10% 25V Ceramic Capacitor', '4.7 µF', 'Capacitance'],
    ['Resistors', '0 Ohm jumper resistor', '0 Ω', 'Resistance'],
    ['Resistors', '1MΩ ±5% resistor', '1 MΩ', 'Resistance'],
  ])('reads the nominal value for %s from %s', (category, description, value, label) => {
    expect(componentValue({ category, description })).toEqual({
      value,
      label,
      source: 'description',
    });
  });

  it('prefers saved ratings, supports unit headers, and preserves zero', () => {
    const part = {
      category: 'Resistors',
      description: '10 kΩ resistor',
      attributes: [{ name: 'Resistance (Ohms)', value: '4700' }],
    };
    expect(componentValue(part)).toMatchObject({ value: '4700 Ω', source: 'attribute' });
    part.attributes.push({ name: 'Resistance', value: '6.8 kΩ ±1%' });
    expect(componentValue(part).value).toBe('6.8 kΩ ±1%');
    expect(
      componentValue({ category: 'Resistors', attributes: [{ name: 'Resistance (Ω)', value: 0 }] })
        .value,
    ).toBe('0 Ω');
    expect(
      componentValue({ category: 'Other', attributes: [{ name: 'Inductance (µH)', value: '33' }] }),
    ).toMatchObject({ value: '33 µH', label: 'Inductance' });
  });

  it('accepts an explicit Value attribute and ignores empty or unavailable ratings', () => {
    expect(
      componentValue({
        category: 'Capacitors',
        attributes: [
          { name: 'Capacitance', value: 'N/A' },
          { name: 'Value', value: '2.2 µF' },
        ],
      }),
    ).toMatchObject({ value: '2.2 µF', source: 'attribute' });
    expect(
      componentValue({ category: 'Other', attributes: [{ name: 'Value', value: '24 V' }] }),
    ).toMatchObject({ value: '24 V', label: 'Value' });
    expect(
      componentValue({
        category: 'Capacitors',
        description: '100nF capacitor',
        attributes: [{ name: 'Capacitance', value: ' ' }],
      }).value,
    ).toBe('100 nF');
  });

  it('does not invent values from part numbers, unrelated ratings, ranges, or conflicting descriptions', () => {
    for (const part of [
      { category: 'Capacitors', name: 'C100NF123', description: '50V 0603 capacitor' },
      {
        category: 'Inductors',
        description: '1A 100mΩ ferrite bead',
        attributes: [{ name: 'DC Resistance', value: '100 mΩ' }],
      },
      {
        category: 'Transistors',
        description: 'MOSFET input capacitance 100pF',
        attributes: [{ name: 'Capacitance', value: '100 pF' }],
      },
      { category: 'Capacitors', name: '100nF capacitor', description: '220nF capacitor' },
      { category: 'Resistors', description: '10–20 kΩ adjustable resistor' },
      {
        category: 'Other',
        attributes: [
          { name: 'Resistance', value: '10 Ω' },
          { name: 'Inductance', value: '2 µH' },
        ],
      },
      { category: 'Integrated circuits', name: 'RP2040' },
    ])
      expect(componentValue(part)).toBeNull();
  });

  it('does not change saved component data when deriving a display value', () => {
    const part = {
      category: 'Other',
      name: 'Example L',
      description: '33uH inductor',
      attributes: [],
    };
    const original = structuredClone(part);
    expect(componentValue(part).value).toBe('33 µH');
    expect(part).toEqual(original);
    expect(
      componentValue({
        category: 'Capacitors',
        name: '100nF capacitor',
        description: '100 nF ceramic capacitor',
      }).value,
    ).toBe('100 nF');
  });
});
