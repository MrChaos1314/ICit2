// Shared by the renderer and Electron's file boundary. A protected file is
// never interpreted as an unprotected one after an authentication error.
const encoder = new TextEncoder();
const plainHeader = encoder.encode('ICIT2PL1');
const sqliteHeader = encoder.encode('SQLite format 3\0');
export const MAX_VAULT_BYTES = 200 * 1024 * 1024;
// Allow switching back to the protected format without increasing the file limit.
export const MAX_DATABASE_BYTES = MAX_VAULT_BYTES - 56;
export const PREFIX_LENGTH = plainHeader.length + sqliteHeader.length;

export function isPlainInventory(bytes) {
  return (
    plainHeader.every((value, i) => bytes?.[i] === value) &&
    sqliteHeader.every((value, i) => bytes[i + plainHeader.length] === value)
  );
}

export function plainDatabase(bytes) {
  if (
    !isPlainInventory(bytes) ||
    bytes.length < 512 + plainHeader.length ||
    bytes.length > MAX_VAULT_BYTES
  )
    throw new Error('Invalid unencrypted ICit2 file.');
  return bytes.subarray(plainHeader.length);
}

export function plainInventory(database) {
  // Reserve enough room to enable password protection again at this size.
  if (database.length > MAX_DATABASE_BYTES)
    throw new Error('Inventory exceeds the 200 MB file limit.');
  const file = new Uint8Array(plainHeader.length + database.length);
  file.set(plainHeader);
  file.set(database, plainHeader.length);
  plainDatabase(file);
  return file;
}
