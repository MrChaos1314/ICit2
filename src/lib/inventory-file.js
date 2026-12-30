import {
  isPlainInventory,
  plainDatabase,
  plainInventory,
} from '../../electron/inventory-format.mjs';
import { seal, unseal } from './crypto';
import { openDatabase } from './database';

export { isPlainInventory };
// An explicit choice is required. An absent or broken key must fail closed.
export const PLAIN_SESSION = Object.freeze({ format: 'plain' });

export function encodeInventory(db, session) {
  const data = db.export();
  return session === PLAIN_SESSION ? plainInventory(data) : seal(data, session);
}

export async function openInventory(bytes, username, password) {
  if (isPlainInventory(bytes)) {
    return { db: await openDatabase(plainDatabase(bytes)), session: PLAIN_SESSION };
  }
  const opened = await unseal(bytes, username, password);
  try {
    return { db: await openDatabase(opened.bytes), session: opened.session };
  } finally {
    opened.bytes.fill(0);
  }
}
