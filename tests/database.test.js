import { describe, it, expect, vi } from 'vitest';
import { fileURLToPath } from 'node:url';
vi.mock('sql.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    default: () =>
      actual.default({
        locateFile: (name) =>
          fileURLToPath(new URL(`../node_modules/sql.js/dist/${name}`, import.meta.url)),
      }),
  };
});
import { openDatabase } from '../src/lib/database';
import { newComponent } from '../src/lib/model';
describe('SQLite inventory', () => {
  it('preserves records, attachments, presets, and deletion history across export/reopen', async () => {
    const db = await openDatabase();
    const file = new Uint8Array([0, 1, 2, 255, 128]);
    const id = db.attach({ name: 'part.step', kind: '3D model', data: file });
    const c = db.put({ ...newComponent(), name: 'Component', attachmentIds: [id] });
    db.put({ id: 'p1', kind: 'preset', name: 'My preset', attributes: [] });
    const reopened = await openDatabase(db.export());
    expect(reopened.id).toBe(db.id);
    expect(reopened.attachment(id).data).toEqual(file);
    expect(reopened.records('component')[0].name).toBe('Component');
    expect(reopened.records('preset')).toHaveLength(1);
    reopened.remove(c);
    expect(reopened.records('component')).toHaveLength(0);
    expect(reopened.records('component', true)[0].deleted).toBe(true);
    reopened.close();
    db.close();
  });
  it('rolls back an import atomically if any record is invalid', async () => {
    const db = await openDatabase();
    expect(() =>
      db.transaction(() => {
        db.put({ ...newComponent(), name: 'Valid' });
        db.put(newComponent());
      }),
    ).toThrow('needs a name');
    expect(db.records()).toHaveLength(0);
    db.close();
  });
});
