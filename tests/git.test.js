import { it, expect } from 'vitest';
import { mkdtemp, writeFile, readFile, rm, symlink } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const { gitAction } = createRequire(import.meta.url)('../electron/git.cjs');
const exec = promisify(execFile);
it('commits only the inventory, pushes, fetches incoming bytes, and pulls without discarding edits', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'icit2-git-'));
  const git = async (cwd, ...args) => (await exec('git', args, { cwd })).stdout;
  try {
    await git(dir, 'init', '--bare', '--initial-branch=main', 'remote');
    await git(dir, 'clone', path.join(dir, 'remote'), 'a');
    const a = path.join(dir, 'a'),
      file = path.join(a, 'inventory.icit');
    for (const [key, value] of [
      ['user.name', 'ICit2 Test'],
      ['user.email', 'test@example.invalid'],
    ])
      await git(a, 'config', key, value);
    await writeFile(file, 'encrypted-test-one');
    await gitAction(file, 'commit');
    await git(a, 'push', '-u', 'origin', 'main');
    await git(dir, 'clone', path.join(dir, 'remote'), 'b');
    const b = path.join(dir, 'b'),
      other = path.join(b, 'inventory.icit');
    for (const [key, value] of [
      ['user.name', 'ICit2 Test'],
      ['user.email', 'test@example.invalid'],
    ])
      await git(b, 'config', key, value);
    await writeFile(other, 'encrypted-test-two');
    await gitAction(other, 'commit');
    await gitAction(other, 'push');
    const fetched = await gitAction(file, 'fetch-copy');
    expect(Buffer.from(fetched.data).toString()).toBe('encrypted-test-two');
    expect(await readFile(file, 'utf8')).toBe('encrypted-test-one');
    await gitAction(file, 'pull');
    expect(await readFile(file, 'utf8')).toBe('encrypted-test-two');
    await writeFile(file, 'local-edit');
    await expect(gitAction(file, 'pull')).rejects.toThrow('Commit tracked changes');
    await writeFile(path.join(a, 'unrelated.txt'), 'keep me');
    await git(a, 'add', 'unrelated.txt');
    await expect(gitAction(file, 'commit')).rejects.toThrow('Other files are staged');
    expect((await gitAction(file, 'status')).upstream).toBe('origin/main');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it('finds an inventory through a directory alias using the canonical Git root', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'icit2-git-alias-'));
  try {
    const repo = path.join(dir, 'repo'),
      alias = path.join(dir, 'alias');
    await exec('git', ['init', '--initial-branch=main', repo]);
    await writeFile(path.join(repo, 'inventory.icit'), 'encrypted-test');
    await symlink(repo, alias, process.platform === 'win32' ? 'junction' : 'dir');
    const status = await gitAction(path.join(alias, 'inventory.icit'), 'status');
    expect(status.branch).toBe('main');
    expect(status.status).toContain('inventory.icit');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it('commits exactly one literal Unicode filename containing brackets', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'icit2-git-name-'));
  const git = async (...args) => (await exec('git', args, { cwd: dir })).stdout;
  try {
    await git('init', '--initial-branch=main');
    await git('config', 'user.name', 'ICit2 Test');
    await git('config', 'user.email', 'local@example.invalid');
    const chosen = 'Geräte [1].icit',
      other = 'Geräte 1.icit';
    for (const file of [chosen, other]) await writeFile(path.join(dir, file), 'initial');
    await git('add', '.');
    await git('commit', '-m', 'Initial inventory copies');
    for (const file of [chosen, other]) await writeFile(path.join(dir, file), 'changed');
    await git('--literal-pathspecs', 'add', '--', chosen);
    await gitAction(path.join(dir, chosen), 'commit');
    expect(await git('show', '--format=', '--name-only', '-z', 'HEAD')).toBe(chosen + '\0');
    expect(await git('diff', '--name-only', '-z')).toBe(other + '\0');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
