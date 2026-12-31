const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const digest = (data) => createHash('sha256').update(data).digest('hex');
const { MAX_VAULT_BYTES: MAX, isPlainInventory, plainDatabase } = require('./inventory-format.mjs');
async function readVault(file) {
  const stat = await fs.stat(file);
  if (stat.size > MAX) throw new Error('Vault exceeds 200 MB.');
  const bytes = await fs.readFile(file);
  return { bytes, hash: digest(bytes) };
}
function validateInventory(bytes) {
  if (isPlainInventory(bytes)) {
    plainDatabase(bytes);
    return;
  }
  if (bytes.length < 56 || bytes.length > MAX || bytes.subarray(0, 8).toString() !== 'ICIT2DB1')
    throw new Error('Only supported encrypted or unencrypted ICit2 files can be saved.');
}
async function atomicSave(file, bytes, expectedHash, protectBackup = false) {
  validateInventory(bytes);
  let old;
  try {
    old = await readVault(file);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  if ((old?.hash || null) !== expectedHash)
    throw new Error(
      'The inventory changed on disk. Your edits are safe in local recovery. Save a copy, then merge the changed file before replacing it.',
    );
  // A no-op save must still check the observed version, but keep the last useful backup.
  if (old?.bytes.equals(bytes)) return old.hash;
  const temp = path.join(path.dirname(file), `.${path.basename(file)}.${randomUUID()}.tmp`);
  try {
    const handle = await fs.open(temp, 'wx', 0o600);
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
    if (old) {
      const current = await readVault(file);
      if (current.hash !== expectedHash)
        throw new Error(
          'The inventory changed during saving. Save a copy and merge the changed file.',
        );
      // When enabling protection, don't create a readable sibling of the
      // protected inventory. The new file contains the same inventory data.
      const backup =
        protectBackup && isPlainInventory(old.bytes) && !isPlainInventory(bytes) ? temp : file;
      await fs.copyFile(backup, `${file}.bak`);
      await fs.chmod(`${file}.bak`, 0o600);
    }
    await fs.rename(temp, file);
    return digest(bytes);
  } finally {
    await fs.unlink(temp).catch(() => {});
  }
}
// Dialogs can return another spelling of the working path, including a directory alias.
async function saveTarget(bound, file) {
  if (bound && !path.relative(bound.file, file)) return bound;
  if (bound) {
    const [activeDir, selectedDir] = await Promise.all(
      [bound.file, file].map((f) =>
        fs.realpath(path.dirname(f)).catch((error) => {
          if (error.code !== 'ENOENT') throw error;
          return path.dirname(f);
        }),
      ),
    );
    if (
      !path.relative(
        path.join(activeDir, path.basename(bound.file)),
        path.join(selectedDir, path.basename(file)),
      )
    )
      return bound;
  }
  try {
    if (bound && !path.relative(await fs.realpath(file), await fs.realpath(bound.file)))
      return bound;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  try {
    return { file, hash: (await readVault(file)).hash };
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return { file, hash: null };
  }
}
module.exports = { readVault, atomicSave, digest, validateInventory, saveTarget };
