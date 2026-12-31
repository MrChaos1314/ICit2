const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');
const { realpath } = require('node:fs/promises');
const run = promisify(execFile);
async function git(cwd, args, binary = false) {
  try {
    const { stdout } = await run('git', ['--literal-pathspecs', ...args], {
      cwd,
      timeout: 60000,
      maxBuffer: 210 * 1024 * 1024,
      encoding: binary ? 'buffer' : 'utf8',
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' },
    });
    return binary || args.includes('-z') ? stdout : stdout.trim();
  } catch (e) {
    throw new Error(String(e.stderr || e.message).slice(0, 2000));
  }
}
async function context(file) {
  if (!file) throw new Error('Save your vault in a Git repository first.');
  // Git reports canonical paths; Windows temp folders can use an 8.3 alias.
  // Resolve both sides before comparing, also supporting directory links.
  const resolvedFile = await realpath(file);
  const root = await realpath(
    await git(path.dirname(resolvedFile), ['rev-parse', '--show-toplevel']),
  );
  const relative = path.relative(root, resolvedFile);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative))
    throw new Error('Inventory must be inside the repository.');
  return { root, relative: relative.split(path.sep).join('/') };
}
async function gitAction(file, action) {
  const { root, relative } = await context(file);
  const status = () => git(root, ['status', '--short']);
  if (action === 'status') {
    const branch = await git(root, ['branch', '--show-current']);
    let remote = '';
    try {
      remote = await git(root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
    } catch {
      /* local only */
    }
    return { root, branch, upstream: remote, status: await status() };
  }
  if (action === 'commit') {
    const staged = await git(root, ['diff', '--cached', '--name-only', '-z']);
    if (
      staged
        .split('\0')
        .filter(Boolean)
        .some((f) => f !== relative)
    )
      throw new Error(
        'Other files are staged in this repository. Commit or unstage them before committing the inventory here.',
      );
    await git(root, ['add', '--', relative]);
    const changes = await git(root, ['diff', '--cached', '--name-only', '-z', '--', relative]);
    if (!changes) return { message: 'Inventory already committed.' };
    return {
      message: await git(root, [
        'commit',
        '-m',
        'Update ICit2 inventory',
        '--only',
        '--',
        relative,
      ]),
    };
  }
  if (action === 'pull') {
    if (await git(root, ['status', '--porcelain', '--untracked-files=no']))
      throw new Error('Commit tracked changes before pulling.');
    return { message: await git(root, ['pull', '--ff-only']) };
  }
  if (action === 'push') return { message: await git(root, ['push']) };
  if (action === 'fetch-copy') {
    await git(root, ['fetch']);
    const bytes = await git(root, ['show', `@{u}:${relative}`], true);
    return { data: new Uint8Array(bytes), name: `incoming-${path.basename(file)}` };
  }
  throw new Error('Unsupported Git action.');
}
module.exports = { gitAction };
