const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { readVault, validateEncrypted, digest } = require('./vault-file.cjs');

function startupVaultStore(userData) {
  const settingsFile = path.join(userData, 'startup-vault.json');
  async function getPath() {
    let settings;
    try {
      settings = JSON.parse(await fs.readFile(settingsFile, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw new Error('Could not read the startup-file setting. Choose your inventory manually.');
    }
    if (settings?.path === null) return null;
    if (typeof settings?.path !== 'string' || !path.isAbsolute(settings.path))
      throw new Error('The startup-file setting must contain an absolute path.');
    return settings.path;
  }
  async function setPath(file) {
    if (file !== null) {
      if (typeof file !== 'string' || !path.isAbsolute(file))
        throw new Error('Choose a saved inventory before enabling automatic opening.');
      validateEncrypted((await readVault(file)).bytes);
    }
    await fs.mkdir(userData, { recursive: true });
    const temporary = `${settingsFile}.${randomUUID()}.tmp`;
    try {
      const handle = await fs.open(temporary, 'wx', 0o600);
      try {
        await handle.writeFile(JSON.stringify({ path: file }, null, 2) + '\n');
        await handle.sync();
      } finally {
        await handle.close();
      }
      await fs.rename(temporary, settingsFile);
    } finally {
      await fs.unlink(temporary).catch(() => {});
    }
    return { path: file };
  }
  async function open() {
    const file = await getPath();
    if (!file) return null;
    try {
      const result = await readVault(file);
      validateEncrypted(result.bytes);
      return { ...result, path: file, name: path.basename(file) };
    } catch {
      return {
        path: file,
        error:
          'The startup inventory is unavailable or is not a supported encrypted file. Check your sync folder, choose another file, or use local recovery.',
      };
    }
  }
  async function preserveRecovery(input) {
    const bytes = Buffer.from(input);
    validateEncrypted(bytes);
    const folder = path.join(userData, 'startup-recovery');
    await fs.mkdir(folder, { recursive: true, mode: 0o700 });
    const file = path.join(folder, `${digest(bytes)}.icit`);
    let handle;
    try {
      handle = await fs.open(file, 'wx', 0o600);
      await handle.writeFile(bytes);
      await handle.sync();
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    } finally {
      await handle?.close();
    }
    // Never replace local recovery unless its separate encrypted copy is intact.
    if ((await readVault(file)).hash !== digest(bytes))
      throw new Error('Could not preserve local recovery. Export it before opening this file.');
    return { path: file };
  }
  return { getPath, setPath, open, preserveRecovery };
}

module.exports = { startupVaultStore };
