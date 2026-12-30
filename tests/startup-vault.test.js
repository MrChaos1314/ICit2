import { it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, readFile, rm, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
const { startupVaultStore } = createRequire(import.meta.url)('../electron/startup-vault.cjs');
const encrypted = () => {
  const bytes = Buffer.alloc(80, 7);
  bytes.write('ICIT2DB1');
  return bytes;
};

it('remembers only the startup path and rereads the latest file after restarting', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'icit2-startup-'));
  try {
    const file = path.join(folder, 'shared inventory.icit');
    const bytes = encrypted();
    await writeFile(file, bytes);
    const store = startupVaultStore(folder);
    expect(await store.open()).toBeNull();
    await store.setPath(file);
    expect(JSON.parse(await readFile(path.join(folder, 'startup-vault.json'), 'utf8'))).toEqual({
      path: file,
    });
    const newer = Buffer.from(bytes);
    newer[79] = 9;
    await writeFile(file, newer);
    const reopened = await startupVaultStore(folder).open();
    expect(reopened.bytes).toEqual(newer);
    expect(reopened.path).toBe(file);
    await store.setPath(null);
    expect(await startupVaultStore(folder).open()).toBeNull();
    expect(await readFile(file)).toEqual(newer);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

it('reports missing or invalid startup inventories without recreating or changing them', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'icit2-startup-missing-'));
  try {
    const file = path.join(folder, 'shared.icit');
    const store = startupVaultStore(folder);
    await writeFile(file, encrypted());
    await store.setPath(file);
    await rm(file);
    expect(await store.open()).toMatchObject({
      path: file,
      error: expect.stringContaining('unavailable'),
    });
    expect(await readdir(folder)).toEqual(['startup-vault.json']);
    await writeFile(file, 'not an inventory');
    expect(await store.open()).toHaveProperty('error');
    expect(await readFile(file, 'utf8')).toBe('not an inventory');
    await expect(store.setPath(file)).rejects.toThrow('encrypted');
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

it('rejects invalid settings and relative paths', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'icit2-startup-settings-'));
  try {
    const store = startupVaultStore(folder);
    await expect(store.setPath('relative.icit')).rejects.toThrow('saved inventory');
    await writeFile(path.join(folder, 'startup-vault.json'), '{broken');
    await expect(store.open()).rejects.toThrow('startup-file setting');
    await writeFile(
      path.join(folder, 'startup-vault.json'),
      JSON.stringify({ path: 'relative.icit' }),
    );
    await expect(store.open()).rejects.toThrow('absolute path');
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

it('preserves distinct encrypted recovery copies and refuses to replace a damaged backup', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'icit2-startup-recovery-'));
  try {
    const store = startupVaultStore(folder),
      bytes = encrypted();
    const first = await store.preserveRecovery(bytes);
    expect(await readFile(first.path)).toEqual(bytes);
    expect(await store.preserveRecovery(bytes)).toEqual(first);
    const other = Buffer.from(bytes);
    other[79] = 10;
    const second = await store.preserveRecovery(other);
    expect(second.path).not.toBe(first.path);
    expect(await readdir(path.dirname(first.path))).toHaveLength(2);
    if (process.platform !== 'win32') expect((await stat(first.path)).mode & 0o777).toBe(0o600);
    await writeFile(first.path, 'damaged');
    await expect(store.preserveRecovery(bytes)).rejects.toThrow('preserve local recovery');
    expect(await readFile(second.path)).toEqual(other);
    await expect(store.preserveRecovery(Buffer.from('plain'))).rejects.toThrow('encrypted');
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
