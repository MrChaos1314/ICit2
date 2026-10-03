import { describe, it, expect } from 'vitest';
import {
  newComponent,
  revision,
  mergePlan,
  resolveConflict,
  isLow,
  validateComponent,
  safeUrl,
} from '../src/lib/model';
import { searchComponents } from '../src/lib/search';
describe('inventory records and merge safety', () => {
  const make = () => revision({ ...newComponent(), name: 'STM32F103', tags: ['prototyping'] });
  it('keeps qualitative quantities separate and validates exact counts', () => {
    const c = make();
    c.stock.level = 'A few';
    expect(isLow(c)).toBe(true);
    c.stock.mode = 'exact';
    c.stock.count = 7;
    expect(isLow(c)).toBe(false);
    c.stock.count = -1;
    expect(() => validateComponent(c)).toThrow('whole number');
    c.stock.count = 1.5;
    expect(() => validateComponent(c)).toThrow('whole number');
  });
  it('recognizes sequential changes without comparing device clocks', () => {
    const original = make(),
      later = revision({ ...original, notes: 'Updated notes', updatedAt: '2000-01-01' }, original);
    expect(mergePlan([original], [later])).toEqual({ updates: [later], conflicts: [] });
    expect(mergePlan([later], [original])).toEqual({ updates: [], conflicts: [] });
    expect(mergePlan([original], [original])).toEqual({ updates: [], conflicts: [] });
  });
  it('requires choices for concurrent quantity changes and deletion conflicts', () => {
    const original = make();
    const local = revision(
      { ...original, stock: { ...original.stock, mode: 'exact', count: 4 } },
      original,
    );
    const incoming = revision(
      { ...original, stock: { ...original.stock, mode: 'exact', count: 6 } },
      original,
    );
    expect(mergePlan([local], [incoming]).conflicts).toHaveLength(1);
    const resolved = resolveConflict(local, incoming, 'incoming');
    expect(resolved.stock.count).toBe(6);
    expect(mergePlan([resolved], [local]).conflicts).toHaveLength(0);
    expect(mergePlan([incoming], [resolved]).updates).toHaveLength(1);
    const deleted = revision({ ...original, deleted: true }, original);
    expect(mergePlan([local], [deleted]).conflicts).toHaveLength(1);
    expect(mergePlan([original], [deleted]).updates[0].deleted).toBe(true);
  });
  it('fuzzy-searches part numbers, ratings, and tags', () => {
    const c = { ...make(), attributes: [{ name: 'Clamping voltage', value: '9.2 V at 1 A' }] };
    expect(searchComponents([c], 'STM32F1033')).toEqual([c]);
    expect(searchComponents([c], 'clamping')).toEqual([c]);
    expect(searchComponents([c], '9.2 V')).toEqual([c]);
    expect(searchComponents([c], 'prototyping')).toEqual([c]);
    expect(searchComponents([c], 'absolutely unrelated')).toEqual([]);
  });
  it('rejects executable link schemes and embedded credentials', () => {
    expect(safeUrl('javascript:alert(1)')).toBe('');
    expect(safeUrl('file:///etc/passwd')).toBe('');
    expect(safeUrl('https://user:pass@example.com')).toBe('');
    expect(safeUrl('https://www.lcsc.com')).toBe('https://www.lcsc.com/');
  });
});
