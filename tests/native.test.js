import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, writeFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { atomicSave, readVault } = require('../electron/vault-file.cjs');
const { publicAddress, supplierHost } = require('../electron/network.cjs');
describe('desktop file and network boundaries', () => {
  it('saves encrypted bytes atomically, backs up, and refuses external overwrites', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'icit2-test-'));
    try {
      const file = path.join(dir, 'inventory.icit'),
        bytes = Buffer.alloc(80);
      bytes.write('ICIT2DB1');
      const first = await atomicSave(file, bytes, null);
      const next = Buffer.from(bytes);
      next[60] = 1;
      await atomicSave(file, next, first);
      expect(await readFile(`${file}.bak`)).toEqual(bytes);
      const current = await readVault(file);
      await atomicSave(file, next, current.hash);
      expect(await readFile(`${file}.bak`)).toEqual(bytes);
      // Windows file permissions use ACLs rather than POSIX mode bits.
      if (process.platform !== 'win32') expect((await stat(file)).mode & 0o777).toBe(0o600);
      await writeFile(file, bytes);
      await expect(atomicSave(file, next, 'wrong-hash')).rejects.toThrow('changed on disk');
      expect((await readVault(file)).bytes).toEqual(bytes);
      await expect(atomicSave(file, Buffer.from('plaintext'), first)).rejects.toThrow(
        'Only supported encrypted',
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it('blocks private networks and supplier hostname spoofing', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '::1',
      '::ffff:127.0.0.1',
      'fc00::1',
      'fe80::1',
    ])
      expect(publicAddress(ip), ip).toBe(false);
    expect(publicAddress('8.8.8.8')).toBe(true);
    expect(publicAddress('2606:4700:4700::1111')).toBe(true);
    expect(supplierHost('www.lcsc.com')).toBe(true);
    expect(supplierHost('mouser.com.evil.test')).toBe(false);
  });
});
