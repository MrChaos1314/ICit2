import { it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

it.runIf(process.platform === 'linux' && process.getuid?.() !== 0)(
  'generates a local source launcher with a literal checkout path and one main category',
  async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'icit2-shortcut-'));
    const dir = path.join(root, 'Geräte 50% $user');
    try {
      await mkdir(path.join(dir, 'scripts'), { recursive: true });
      await mkdir(path.join(dir, 'public'));
      const installer = path.join(dir, 'scripts', 'install-linux.sh');
      await copyFile('scripts/install-linux.sh', installer);
      await writeFile(path.join(dir, 'public', 'icon.png'), '');
      await writeFile(path.join(dir, 'start.sh'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      execFileSync('bash', [installer, '--source-shortcut']);
      const file = path.join(dir, 'ICit2.desktop');
      const text = await readFile(file, 'utf8');
      expect((await stat(file)).mode & 0o100).toBeTruthy();
      expect(text).toContain(
        'Exec="' + dir.replaceAll('%', '%%').replaceAll('$', '\\\\$') + '/start.sh"',
      );
      expect(text).toContain('Path=' + dir + '\n');
      expect(text).toContain('Icon=' + dir + '/public/icon.png\n');
      expect(text).toContain('Categories=Utility;\n');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
