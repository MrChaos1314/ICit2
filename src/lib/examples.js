import { newComponent } from './model';
export function exampleComponents() {
  return [
    {
      name: 'RP2040',
      mpn: 'RP2040',
      manufacturer: 'Raspberry Pi',
      category: 'Microcontrollers',
      package: 'QFN-56',
      description: 'Dual-core Arm Cortex-M0+ microcontroller',
      location: 'A1 · MCU drawer',
      stock: { mode: 'exact', count: 12, lowAt: 5, level: 'Unknown' },
      attributes: [
        {
          name: 'Clock speed',
          value: '133 MHz',
          help: 'Check the datasheet for operating conditions.',
        },
      ],
      tags: ['ARM', 'USB', 'example'],
    },
    {
      name: 'NE555 timer',
      mpn: 'NE555',
      manufacturer: 'Texas Instruments',
      category: 'Integrated circuits',
      package: 'SOIC-8',
      description: 'Classic precision timer',
      location: 'A2 · Timers',
      stock: { mode: 'level', count: 0, lowAt: 5, level: 'A few' },
      tags: ['timer', 'example'],
    },
    {
      name: '10 kΩ resistor',
      mpn: '',
      category: 'Resistors',
      package: '0603',
      description: 'General-purpose pull-up resistor',
      location: 'R3 · 0603 strips',
      stock: { mode: 'level', count: 0, lowAt: 5, level: 'Plenty' },
      attributes: [
        {
          name: 'Resistance',
          value: '10 kΩ',
          help: 'Check tolerance and power rating as well as resistance.',
        },
      ],
      tags: ['passive', 'example'],
      kicad: {
        symbol: 'Device:R',
        footprint: 'Resistor_SMD:R_0603_1608Metric',
        status: 'Suggested — verify dimensions and pinout',
      },
    },
    {
      name: '100 nF capacitor',
      category: 'Capacitors',
      package: '0603',
      description: 'Ceramic decoupling capacitor',
      location: 'C1 · Ceramics',
      stock: { mode: 'level', count: 0, lowAt: 5, level: 'Medium' },
      tags: ['decoupling', 'example'],
      attributes: [
        {
          name: 'Capacitance',
          value: '100 nF',
          help: 'Verify voltage rating and DC-bias behavior for the actual part.',
        },
      ],
    },
  ].map((values) => ({
    ...newComponent(),
    ...values,
    notes: 'Example record. Replace with your actual part specifications and stock.',
  }));
}
