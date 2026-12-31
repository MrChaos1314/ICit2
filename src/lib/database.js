import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { revision, validateComponent } from './model';
import { validateBomRecord } from './bom';
import { reconcileWarningResolutions } from './warnings';
import { reconcileCountCheck } from './counting';
import { validateImportReceipt } from './import-history';
import { MAX_DATABASE_BYTES } from '../../electron/inventory-format.mjs';
import { validatePreferences } from './preferences';
let sqlPromise;
export async function openDatabase(bytes) {
  sqlPromise ||= initSqlJs({ locateFile: () => wasmUrl });
  const SQL = await sqlPromise;
  const db = bytes ? new SQL.Database(bytes) : new SQL.Database();
  try {
    if (!bytes) {
      db.run(
        'CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE records (id TEXT PRIMARY KEY, kind TEXT NOT NULL, data TEXT NOT NULL); CREATE TABLE attachments (id TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL, kind TEXT NOT NULL, data BLOB NOT NULL);',
      );
      db.run('INSERT INTO meta VALUES (?, ?), (?, ?)', [
        'version',
        '1',
        'vaultId',
        crypto.randomUUID(),
      ]);
    }
    if (db.exec("SELECT value FROM meta WHERE key='version'")[0]?.values[0][0] !== '1')
      throw new Error('Unsupported database version.');
    const check = db.exec('PRAGMA quick_check')[0]?.values[0][0];
    if (check !== 'ok') throw new Error('Database integrity check failed.');
    const pageSize = db.exec('PRAGMA page_size')[0].values[0][0];
    const maxPages = Math.floor(MAX_DATABASE_BYTES / pageSize);
    const checkSize = () => {
      // db.export() closes SQLite and would discard the pending transaction.
      if (db.exec('PRAGMA page_count')[0].values[0][0] > maxPages)
        throw new Error(
          'This change would exceed the 200 MB inventory limit. No changes were applied. Use smaller files or a separate inventory.',
        );
    };
    let generation = 0;
    let writing = false;
    const api = {
      db,
      get generation() {
        return generation;
      },
      id: db.exec("SELECT value FROM meta WHERE key='vaultId'")[0]?.values[0][0],
      records(kind, includeDeleted = false) {
        const stmt = db.prepare(
          kind ? 'SELECT data FROM records WHERE kind=?' : 'SELECT data FROM records',
        );
        if (kind) stmt.bind([kind]);
        const rows = [];
        try {
          while (stmt.step()) {
            const r = JSON.parse(stmt.getAsObject().data);
            if (includeDeleted || !r.deleted) rows.push(r);
          }
        } finally {
          stmt.free();
        }
        return rows;
      },
      put(record, raw = false) {
        if (!writing) return api.transaction(() => api.put(record, raw));
        const stmt = db.prepare('SELECT data FROM records WHERE id=?');
        stmt.bind([record.id]);
        let old;
        try {
          if (stmt.step()) old = JSON.parse(stmt.getAsObject().data);
        } finally {
          stmt.free();
        }
        const validated =
          record.kind === 'preferences'
            ? validatePreferences(record)
            : record.deleted
              ? record
              : record.kind === 'component'
                ? validateComponent(record)
                : record.kind === 'import'
                  ? validateImportReceipt(record)
                  : ['project', 'build'].includes(record.kind)
                    ? validateBomRecord(record)
                    : record;
        const normalized =
          !raw && validated.kind === 'component' && !validated.deleted
            ? reconcileWarningResolutions(reconcileCountCheck(validated, old))
            : validated;
        const r = raw ? normalized : revision(normalized, old);
        db.run('INSERT OR REPLACE INTO records VALUES (?, ?, ?)', [
          r.id,
          r.kind,
          JSON.stringify(r),
        ]);
        return r;
      },
      remove(record) {
        return api.put({ ...record, deleted: true });
      },
      transaction(fn) {
        db.run('BEGIN');
        writing = true;
        try {
          const result = fn();
          checkSize();
          db.run('COMMIT');
          generation++;
          return result;
        } catch (e) {
          db.run('ROLLBACK');
          throw e;
        } finally {
          writing = false;
        }
      },
      attach({
        id = crypto.randomUUID(),
        name,
        mime = 'application/octet-stream',
        kind = 'Other',
        data,
      }) {
        if (!writing) return api.transaction(() => api.attach({ id, name, mime, kind, data }));
        if ((data.byteLength ?? data.length) > 20 * 1024 * 1024)
          throw new Error('Each attachment must be 20 MB or smaller.');
        db.run('INSERT OR IGNORE INTO attachments VALUES (?, ?, ?, ?, ?)', [
          id,
          name,
          mime,
          kind,
          new Uint8Array(data),
        ]);
        checkSize();
        return id;
      },
      attachment(id) {
        const stmt = db.prepare('SELECT * FROM attachments WHERE id=?');
        stmt.bind([id]);
        try {
          return stmt.step() ? stmt.getAsObject() : null;
        } finally {
          stmt.free();
        }
      },
      attachmentInfo(id) {
        const stmt = db.prepare(
          'SELECT id, name, mime, kind, length(data) AS size FROM attachments WHERE id=?',
        );
        stmt.bind([id]);
        try {
          return stmt.step() ? stmt.getAsObject() : null;
        } finally {
          stmt.free();
        }
      },
      attachments() {
        const stmt = db.prepare('SELECT * FROM attachments');
        const rows = [];
        try {
          while (stmt.step()) rows.push(stmt.getAsObject());
        } finally {
          stmt.free();
        }
        return rows;
      },
      export() {
        return db.export();
      },
      close() {
        db.close();
      },
    };
    for (const r of api.records(undefined, true)) {
      if (
        !r.id ||
        !r.revision ||
        !['component', 'preset', 'project', 'build', 'import', 'preferences'].includes(r.kind) ||
        !Array.isArray(r.ancestors)
      )
        throw new Error('Invalid record in inventory.');
      if (r.kind === 'component' && !r.deleted) validateComponent(r);
      if (['project', 'build'].includes(r.kind) && !r.deleted) validateBomRecord(r);
      if (r.kind === 'import' && !r.deleted) validateImportReceipt(r);
      if (r.kind === 'preferences') validatePreferences(r);
    }
    return api;
  } catch (e) {
    db.close();
    throw e;
  }
}
