import { describe, it, expect } from 'vitest';
import { createSession, seal, unseal } from '../src/lib/crypto';
describe('portable encrypted vault', () => {
  it('round trips binary data, uses fresh IVs, and rejects wrong credentials or tampering', async () => {
    const bytes = new TextEncoder().encode('SQLite format 3\0private inventory RP2040');
    const session = await createSession('mrchaos', 'long-enough-passphrase');
    const first = await seal(bytes, session),
      second = await seal(bytes, session);
    expect(first).not.toEqual(second);
    expect(new TextDecoder().decode(first)).not.toContain('RP2040');
    expect((await unseal(first, 'mrchaos', 'long-enough-passphrase')).bytes).toEqual(bytes);
    await expect(unseal(first, 'someone-else', 'long-enough-passphrase')).rejects.toThrow(
      'Unable to unlock',
    );
    await expect(unseal(first, 'mrchaos', 'wrong-password')).rejects.toThrow('Unable to unlock');
    const tampered = first.slice();
    tampered[tampered.length - 1] ^= 1;
    await expect(unseal(tampered, 'mrchaos', 'long-enough-passphrase')).rejects.toThrow(
      'Unable to unlock',
    );
    const header = first.slice();
    header[8] ^= 1;
    await expect(unseal(header, 'mrchaos', 'long-enough-passphrase')).rejects.toThrow(
      'Unable to unlock',
    );
  });
  it('rejects malformed envelopes and weak creation credentials', async () => {
    await expect(createSession('user', 'short')).rejects.toThrow('at least 12');
    await expect(createSession('', 'long-enough-passphrase')).rejects.toThrow('both');
    await expect(unseal(new Uint8Array(80), 'user', 'pass')).rejects.toThrow('not a supported');
  });
});
