import { packager } from '@electron/packager';
import { chmod, cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
const platform =
  process.argv.find((a) => a.startsWith('--platform='))?.split('=')[1] || process.platform;
const arch = process.argv.find((a) => a.startsWith('--arch='))?.split('=')[1] || process.arch;
const { version: electronVersion } = JSON.parse(
  await readFile('node_modules/electron/package.json', 'utf8'),
);
// Package only the runtime files, never the checkout, credentials, or user inventories.
const staging = await mkdtemp(path.join(tmpdir(), 'icit2-package-'));
try {
  for (const entry of ['dist', 'electron', 'public', 'package.json', 'LICENSE'])
    await cp(entry, path.join(staging, entry), { recursive: true });
  const output = await packager({
    dir: staging,
    name: 'ICit2',
    platform,
    arch,
    electronVersion,
    out: path.resolve('release'),
    overwrite: true,
    asar: true,
    prune: false,
    icon: path.resolve('public/icon'),
    appBundleId: 'org.icit2.inventory',
    appCategoryType: 'public.app-category.productivity',
  });
  // Packager's temporary directory is private (0700). A system installation
  // owns this folder as root, so ordinary users need read/traverse permission.
  if (platform === 'linux') for (const directory of output) await chmod(directory, 0o755);
  console.log(`Packaged ICit2: ${output.join(', ')}`);
} finally {
  await rm(staging, { recursive: true, force: true });
}
