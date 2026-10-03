// Supplier taxonomies vary; keep the original path alongside the suggested library category.
export function inferCategory(value) {
  const segments = String(value || '')
    .split(/\s*(?:>|»|\||\/)\s*/)
    .filter(Boolean)
    .reverse();
  const rules = [
    ['Modules', /\b(?:modules?|development boards?|evaluation boards?|single.board computers?)\b/i],
    [
      'Integrated circuits',
      /\b(?:gate drivers?|diode controllers?|led drivers?|digital potentiometers?)\b/i,
    ],
    ['Microcontrollers', /\b(?:microcontrollers?|MCUs?)\b|微控制器/i],
    ['Resistors', /\b(?:resistors?|potentiometers?|rheostats?|thermistors?)\b|电阻/i],
    ['Capacitors', /\bcapacitors?\b|电容/i],
    ['Transistors', /\b(?:transistors?|mosfets?|j?fets?|igbts?|bipolar)\b|晶体管|场效应/i],
    ['Diodes', /\b(?:diodes?|rectifiers?|LEDs?|TVS|thyristors?|triacs?)\b|二极管/i],
    ['Connectors', /\b(?:connectors?|headers?|sockets?|terminal blocks?)\b|连接器/i],
    ['Inductors', /\b(?:inductors?|chokes?|ferrite beads?)\b|电感/i],
    [
      'Integrated circuits',
      /\b(?:integrated circuits?|ICs?|amplifiers?|comparators?|logic|memory|microprocessors?|FPGAs?|voltage regulators?|clock.{0,3}timing|timers?)\b|集成电路/i,
    ],
  ];
  for (const segment of segments)
    for (const [category, pattern] of rules) if (pattern.test(segment)) return category;
  return 'Other';
}
