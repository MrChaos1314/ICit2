import { describe, expect, it } from 'vitest';
import { parseSExpression, kicadPreview } from '../src/lib/preview/kicad';
import { previewType, attachmentKind, mediaFiles } from '../src/lib/preview/files';
import { footprint, schematic, symbols } from './fixtures/media';

describe('offline media previews', () => {
  it('identifies file types independently from a chosen attachment category', () => {
    for (const [name, type, kind] of [
      ['part.STEP', 'model', '3D model'],
      ['part.stl', 'model', '3D model'],
      ['part.kicad_mod', 'kicad', 'Footprint'],
      ['Device.kicad_sym', 'kicad', 'Symbol'],
      ['main.kicad_sch', 'kicad', 'Schematic'],
      ['circuit.svg', 'image', 'Image'],
      ['sheet.pdf', 'pdf', 'Other'],
      ['native.SchDoc', 'unsupported', 'Schematic'],
    ]) {
      expect(previewType({ name, mime: 'application/octet-stream' })).toBe(type);
      expect(attachmentKind(name, 'application/octet-stream')).toBe(kind);
    }
  });
  it('orders manual photos first, then drawings, documents, and 3D models without changing input', () => {
    const files = [
      { id: 'model', name: 'part.stl' },
      { id: 'supplier-image-123', name: 'photo.jpg' },
      { id: 'my-photo', name: 'mine.png' },
      { id: 'footprint', name: 'part.kicad_mod' },
    ];
    expect(mediaFiles(files).map((f) => f.id)).toEqual([
      'my-photo',
      'supplier-image-123',
      'footprint',
      'model',
    ]);
    expect(files[0].id).toBe('model');
  });
  it('parses quoted parentheses and escaped text without evaluating values', () => {
    expect(parseSExpression('(text "a (b) \\"c\\"" (at 1 2))')).toEqual([
      'text',
      'a (b) "c"',
      ['at', '1', '2'],
    ]);
    for (const text of ['(a', 'a)', '(a) (b)', '(a "bad)', '('.repeat(90) + 'a' + ')'.repeat(90)])
      expect(() => parseSExpression(text)).toThrow();
  });
  it('renders footprint pads, outlines, arcs, drill holes and pad numbers with finite bounds', () => {
    const drawing = kicadPreview(footprint);
    expect(drawing.shapes.filter((s) => s.type === 'text').map((s) => s.text)).toEqual(['1', '2']);
    expect(drawing.shapes.some((s) => s.fill === '#ddad50')).toBe(true);
    expect(drawing.shapes.some((s) => s.fill === '#ffffff')).toBe(true);
    expect(drawing.viewBox.every(Number.isFinite)).toBe(true);
    expect(drawing.viewBox[2]).toBeGreaterThan(4);
    expect(drawing.warnings).toEqual([]);
  });
  it('selects exact symbols, resolves inheritance, and lists multiple units', () => {
    const r = kicadPreview(symbols, { symbol: 'Device:R' }),
      two = kicadPreview(symbols, { symbol: 'TwoUnits', unit: 2 });
    expect(r.symbol).toBe('R');
    expect(r.symbols).toEqual(['R', 'TwoUnits']);
    expect(two.units).toEqual([1, 2]);
    expect(two.shapes.length).toBeGreaterThan(1);
    expect(() =>
      kicadPreview('(kicad_symbol_lib (symbol "A" (extends "B")) (symbol "B" (extends "A")))'),
    ).toThrow('Cyclic');
  });
  it('places embedded schematic symbols and draws wires, labels and junctions', () => {
    const d = kicadPreview(schematic);
    expect(d.shapes.filter((s) => s.type === 'text').map((s) => s.text)).toContain('R1');
    expect(d.shapes.some((s) => s.text === 'OUTPUT')).toBe(true);
    expect(d.shapes.some((s) => s.color === '#23704b')).toBe(true);
    expect(d.viewBox[0]).toBeGreaterThan(10);
    expect(d.viewBox[1]).toBeGreaterThan(10);
    expect(d.warnings).toEqual([]);
  });
  it('reports unsupported geometry and missing dependencies rather than presenting a complete design', () => {
    expect(
      kicadPreview(
        footprint.replace('(pad "1" smd roundrect', '(pad "1" smd custom'),
      ).warnings.join(),
    ).toContain('Custom');
    expect(
      kicadPreview(
        schematic.replace('(lib_id "Device:R")', '(lib_id "Missing:R")'),
      ).warnings.join(),
    ).toContain('no embedded');
    expect(() => kicadPreview(footprint.replace('(at -2 0)', '(at NaN 0)'))).toThrow('Invalid');
    expect(() => kicadPreview('(kicad_pcb)')).toThrow('Preview supports');
  });
});
