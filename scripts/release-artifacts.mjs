import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const platform = process.platform;
if (!['linux', 'win32'].includes(platform) || process.arch !== 'x64')
  throw new Error('Release installers currently support Linux and Windows x64.');
const packaged = path.resolve(`release/ICit2-${platform}-x64`);
const output = path.resolve('release/installers');
await mkdir(output, { recursive: true });
execFileSync(
  process.execPath,
  [
    'node_modules/electron-builder/out/cli/cli.js',
    '--config',
    'electron-builder.json',
    '--prepackaged',
    packaged,
    platform === 'linux' ? '--linux' : '--win',
    '--x64',
    '--publish',
    'never',
  ],
  { stdio: 'inherit' },
);
if (platform === 'linux') {
  await cp('scripts/install-linux.sh', path.join(packaged, 'install.sh'));
  await cp('public/icon.png', path.join(packaged, 'icon.png'));
  await writeFile(
    path.join(packaged, 'INSTALL.txt'),
    'Close ICit2 before installing or updating.\nRun bash install.sh as your normal user.\n' +
      'Then open ICit2 from your application menu. No Node.js is needed.\n' +
      'Your inventory and profile are kept separately from the application.\n' +
      'See https://github.com/MrChaos1314/ICit2/blob/main/docs/INSTALL.md for details.\n',
  );
  execFileSync(
    'tar',
    [
      '-czf',
      path.join(output, `ICit2-${version}-linux-x64.tar.gz`),
      '-C',
      'release',
      'ICit2-linux-x64',
    ],
    { stdio: 'inherit' },
  );
}
