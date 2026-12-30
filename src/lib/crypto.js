import { MAX_VAULT_BYTES } from '../../electron/inventory-format.mjs';

const MAGIC = new TextEncoder().encode('ICIT2DB1');
const HEADER_SIZE = 40;
export const ITERATIONS = 600000;
export { MAX_VAULT_BYTES };

function header(salt, iv) {
  const bytes = new Uint8Array(HEADER_SIZE);
  bytes.set(MAGIC);
  bytes.set(salt, 8);
  bytes.set(iv, 24);
  new DataView(bytes.buffer).setUint32(36, ITERATIONS);
  return bytes;
}

export async function deriveKey(username, password, salt) {
  if (!username.trim() || !password)
    throw new Error('Enter both your vault username and password.');
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(JSON.stringify([username.trim().normalize('NFC'), password])),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function createSession(username, password) {
  if (password.length < 12)
    throw new Error('Use a password or passphrase of at least 12 characters.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { key: await deriveKey(username, password, salt), salt };
}

export async function seal(bytes, session) {
  if (bytes.length > MAX_VAULT_BYTES - 56)
    throw new Error('Vault exceeds the 200 MB limit. Remove large attachments before saving.');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aad = header(session.salt, iv);
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    session.key,
    bytes,
  );
  const result = new Uint8Array(HEADER_SIZE + encrypted.byteLength);
  result.set(aad);
  result.set(new Uint8Array(encrypted), HEADER_SIZE);
  return result;
}

export async function unseal(input, username, password) {
  const bytes = new Uint8Array(input);
  if (bytes.length < 56 || bytes.length > MAX_VAULT_BYTES || !MAGIC.every((v, i) => bytes[i] === v))
    throw new Error('This is not a supported ICit2 encrypted inventory.');
  if (new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(36) !== ITERATIONS)
    throw new Error('Unsupported encryption parameters. Update ICit2 to open this vault.');
  const salt = bytes.slice(8, 24),
    iv = bytes.slice(24, 36);
  const key = await deriveKey(username, password, salt);
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: bytes.slice(0, HEADER_SIZE) },
      key,
      bytes.slice(HEADER_SIZE),
    );
    return { bytes: new Uint8Array(plain), session: { key, salt } };
  } catch {
    throw new Error(
      'Unable to unlock. Check the username and password, or restore an undamaged copy of the file.',
    );
  }
}
