export const footprint = `(footprint "Demo_2Pad" (version 20241229) (layer "F.Cu")
(fp_rect (start -2 -1) (end 2 1) (stroke (width 0.15) (type default)) (fill none) (layer "F.SilkS"))
(fp_arc (start -2 -1) (mid 0 -2) (end 2 -1) (stroke (width 0.1)) (layer "F.Fab"))
(pad "1" smd roundrect (at -2 0) (size 1 1.5) (layers "F.Cu" "F.Paste" "F.Mask") (roundrect_rratio 0.2))
(pad "2" thru_hole circle (at 2 0) (size 1.5 1.5) (drill 0.6) (layers "*.Cu" "*.Mask")))`;
const symbolBody = `(symbol "R_0_1" (rectangle (start -1 -2) (end 1 2) (stroke (width 0.2)) (fill (type background))))
(symbol "R_1_1"
  (pin passive line (at 0 3.5 270) (length 1.5) (name "~") (number "1"))
  (pin passive line (at 0 -3.5 90) (length 1.5) (name "~") (number "2")))`;
export const symbols = `(kicad_symbol_lib (version 20231120)
(symbol "R" ${symbolBody})
(symbol "TwoUnits" (extends "R") (symbol "TwoUnits_2_1" (circle (center 0 0) (radius 3) (stroke (width 0.2)) (fill (type none)))))
)`;
export const schematic = `(kicad_sch (version 20231120)
(lib_symbols (symbol "Device:R" ${symbolBody}))
(symbol (lib_id "Device:R") (at 25 25 90) (unit 1)
 (property "Reference" "R1" (at 25 21 0) (effects (font (size 1.27 1.27)))))
(wire (pts (xy 20 25) (xy 21.5 25)) (stroke (width 0.2)))
(wire (pts (xy 28.5 25) (xy 34 25)) (stroke (width 0.2)))
(junction (at 34 25) (diameter 0.6))
(label "OUTPUT" (at 35 25 0) (effects (font (size 1.27 1.27)))))`;
export const obj =
  'o Tetrahedron\nv 0 0 0\nv 10 0 0\nv 0 10 0\nv 0 0 10\nf 1 3 2\nf 1 2 4\nf 1 4 3\nf 2 3 4\n';
export const stl =
  'solid tetra\n' +
  [
    [
      [0, 0, 0],
      [0, 10, 0],
      [10, 0, 0],
    ],
    [
      [0, 0, 0],
      [10, 0, 0],
      [0, 0, 10],
    ],
    [
      [0, 0, 0],
      [0, 0, 10],
      [0, 10, 0],
    ],
    [
      [10, 0, 0],
      [0, 10, 0],
      [0, 0, 10],
    ],
  ]
    .map(
      (face) =>
        `facet normal 0 0 0\nouter loop\n${face.map((v) => `vertex ${v.join(' ')}`).join('\n')}\nendloop\nendfacet`,
    )
    .join('\n') +
  '\nendsolid tetra';
export const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
  'base64',
);
export function pdf() {
  const stream = (text) => `BT /F1 16 Tf 30 130 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 240 180] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 240 180] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...['Schematic overview', 'Schematic page two'].map(
      (t) => `<< /Length ${stream(t).length} >>\nstream\n${stream(t)}\nendstream`,
    ),
  ];
  let text = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((o, i) => {
    offsets.push(text.length);
    text += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = text.length;
  text +=
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets
      .slice(1)
      .map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)
      .join('');
  return Buffer.from(
    text + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`,
  );
}
