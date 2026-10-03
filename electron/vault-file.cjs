const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const digest = (data) => createHash('sha256').update(data).digest('hex');
const MAX = 200 * 1024 * 1024;
async function readVault(file) {
  const stat = await fs.stat(file);
  if (stat.size > MAX) throw new Error('Vault exceeds 200 MB.');
  const bytes = await fs.readFile(file);
  return { bytes, hash: digest(bytes) };
}
function validateEncrypted(bytes) {
  if (bytes.length < 56 || bytes.length > MAX || bytes.subarray(0, 8).toString() !== 'ICIT2DB1')
    throw new Error('Only supported encrypted ICit2 files can be saved.');
}
async function atomicSave(file, bytes, expectedHash) {
  validateEncrypted(bytes);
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
      await fs.copyFile(file, `${file}.bak`);
      await fs.chmod(`${file}.bak`, 0o600);
    }
    await fs.rename(temp, file);
    return digest(bytes);
  } finally {
    await fs.unlink(temp).catch(() => {});
  }
}
module.exports = { readVault, atomicSave, digest, validateEncrypted };
