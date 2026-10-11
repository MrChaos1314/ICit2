"""Build a compact offline index from an official KiCad library installation.
Usage: python scripts/build-kicad-index.py /usr/share/kicad --version 10.0.6
Only names and symbol-to-footprint associations are copied; no geometry or user libraries.
"""
import argparse
import json
import re
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('library_root', type=Path)
parser.add_argument('--version', required=True)
args = parser.parse_args()
footprints = sorted(f'{p.parent.stem}:{p.stem}' for p in (args.library_root / 'footprints').glob('*.pretty/*.kicad_mod'))
available = set(footprints)
symbols = []
# Official generated libraries use one tab for root symbols; nested drawing symbols use more.
root_symbol = re.compile(r'^\t\(symbol "((?:\\.|[^"\\])*)"', re.M)
property_fp = re.compile(r'\(property "Footprint" "([^"\n]*)"')
parent_symbol = re.compile(r'\(extends "([^"\n]+)"')
for path in sorted((args.library_root / 'symbols').glob('*.kicad_sym')):
    source = path.read_text()
    starts = list(root_symbol.finditer(source))
    if not starts:
        raise ValueError(f'No root symbols in {path}; check the library format before regenerating.')
    entries = {}
    for i, start in enumerate(starts):
        block = source[start.end():starts[i+1].start() if i+1 < len(starts) else len(source)]
        fp, parent = property_fp.search(block), parent_symbol.search(block)
        entries[start.group(1)] = (fp.group(1) if fp else None, parent.group(1) if parent else None)
    def resolve(name, seen):
        if name in seen or name not in entries:
            return ''
        fp, parent = entries[name]
        return fp if fp is not None else resolve(parent, seen | {name})
    for name in entries:
        footprint = resolve(name, set())
        if footprint in available:
            symbols.append([f'{path.stem}:{name}', footprint])
result = {'version': args.version, 'source': 'https://gitlab.com/kicad/libraries', 'license': 'CC-BY-SA-4.0 with KiCad library exception', 'footprints': footprints, 'symbols': symbols}
target = Path(__file__).resolve().parent.parent / 'src/data/kicad-index.json'
target.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n')
print(f'Indexed {len(footprints)} footprints and {len(symbols)} symbol associations ({target.stat().st_size:,} bytes).')
