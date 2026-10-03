import { describe, it, expect } from 'vitest';
import { resourceGroups, resourceKind } from '../src/lib/resources';
import { newComponent } from '../src/lib/model';

describe('available resource groups', () => {
  it('counts existing embedded files and usable links, ignoring missing files and empty links', () => {
    const files = [
      { id: 'supplier-image-abc', name: 'supplier.png', kind: 'Image' },
      { id: 'photo', name: 'manual.png', kind: 'Image' },
      { id: 'cad', name: 'part.kicad_mod', kind: 'Other' },
    ];
    const groups = resourceGroups(
      {
        ...newComponent(),
        attachmentIds: ['supplier-image-abc', 'photo', 'photo', 'cad', 'missing'],
        links: [
          { kind: 'Datasheet', url: '' },
          { kind: 'Reference', url: 'javascript:alert(1)' },
          { kind: 'Image', url: 'https://example.com/part.png' },
          { kind: 'Product', url: 'https://example.com/part' },
        ],
      },
      (id) => files.find((f) => f.id === id),
    );
    expect(groups.map((g) => g.kind)).toEqual(['Image', 'Footprint', 'Product']);
    expect(groups[0].files.map((f) => f.id)).toEqual(['photo', 'supplier-image-abc']);
    expect(groups[0].links).toHaveLength(1);
    expect(groups[2].files).toEqual([]);
  });
  it('preserves explicit resource labels and recognizes older untyped files', () => {
    expect(resourceKind({ name: 'circuit.svg', kind: 'Schematic' })).toBe('Schematic');
    expect(resourceKind({ name: 'part.step', kind: 'Other' })).toBe('3D model');
    expect(resourceKind({ url: 'https://example.com/part.pdf?download=1' })).toBe('Datasheet');
    expect(resourceKind({ name: 'unknown.bin' })).toBe('Other');
  });
});
