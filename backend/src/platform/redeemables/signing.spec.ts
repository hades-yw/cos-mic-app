import { publicKeyRaw, signedCode, verifyCode } from './signing.js';

describe('signed codes', () => {
  beforeAll(() => {
    process.env.REDEEMABLE_SIGNING_SEED = 'test-seed';
  });

  it('verifies a code for its own event and kind', () => {
    const code = signedCode('event-1', 'entry_ticket');
    expect(verifyCode(code, 'event-1', 'entry_ticket')).toBe(true);
  });

  it('rejects a code for another event or kind', () => {
    const code = signedCode('event-1', 'entry_ticket');
    expect(verifyCode(code, 'event-2', 'entry_ticket')).toBe(false);
    expect(verifyCode(code, 'event-1', 'merch_pickup')).toBe(false);
  });

  it('rejects tampered or unsigned codes', () => {
    const [token, sig] = signedCode('event-1', 'entry_ticket').split('.');
    expect(verifyCode(`${token}x.${sig}`, 'event-1', 'entry_ticket')).toBe(false);
    expect(verifyCode(token, 'event-1', 'entry_ticket')).toBe(false);
    expect(verifyCode('a.b', 'event-1', 'entry_ticket')).toBe(false);
  });

  it('exposes a 32-byte public key', () => {
    expect(Buffer.from(publicKeyRaw(), 'base64url')).toHaveLength(32);
  });
});
