# Media previews

The viewer uses embedded attachments, so previews travel with the encrypted inventory and work offline. Attach a file or explicitly download its URL into the vault to make it available; opening the viewer does not fetch remote resources. Use the eye button beside an attachment to jump to it. Arrows wrap around the file list; selecting files, zooming, and rotating do not change inventory data.

- **Images:** PNG, JPEG, WebP, GIF, AVIF, BMP, and SVG, with fit/zoom controls. SVG files render as images.
- **KiCad 6+ geometry:** `.kicad_mod` footprints, `.kicad_sym` symbol libraries with symbol/unit selection, and `.kicad_sch` sheets with embedded symbols. Includes common outlines, pads, drill holes, pins, wires, labels, and junctions. This is a quick geometry preview: lettering, pin decorations, rounded/custom pads and slotted holes may differ from KiCad. Omitted supported-file objects and missing symbol definitions are reported. Hierarchical child sheets are not loaded. Use an SVG/PDF export for a complete rendered drawing and verify the original before fabrication.
- **PDF:** local canvas rendering and previous/next page controls. Password-protected PDFs can be downloaded for an external reader.
- **3D:** STEP/STP, STL, OBJ, IGES/IGS, and BREP surfaces. Drag to orbit, scroll/pinch to zoom, and right-drag to pan; Reset 3D view fits the model. OBJ material/texture dependencies are not fetched. WebGL is required for 3D display.
- **Other formats:** original downloads remain available. Export Altium/legacy schematics to SVG or PDF, and unsupported 3D formats to STEP/STL/OBJ for previews.

Limits: 20 MB per attachment, 8 MB for the KiCad parser, 20,000 drawing objects, and 2 million converted 3D vertices. CAD conversion runs in a disposable worker with a 45-second timeout; switching files or closing/locking terminates it. PDF/3D code loads when used, and its bundled assets are included in the offline cache. No preview service receives file contents. Dependency notices are in [`public/licenses/README.txt`](../public/licenses/README.txt); rendering uses [Three.js](https://threejs.org/), [occt-import-js](https://github.com/kovacsv/occt-import-js), and [PDF.js](https://mozilla.github.io/pdf.js/). The KiCad parser follows the [published S-expression format](https://dev-docs.kicad.org/en/file-formats/sexpr-intro/).

[Back to the project README](../README.md)
