import { randomBytes } from 'node:crypto';
import { decryptCredentials, encryptCredentials } from './credentials.js';

describe('credentials', () => {
  beforeEach(() => {
    process.env.PAYMENT_CREDENTIALS_KEY = randomBytes(32).toString('base64');
  });

  it('round-trips and does not store plaintext', () => {
    const stored = encryptCredentials({ apiKey: 'secret-key' });
    expect(stored).not.toContain('secret-key');
    expect(decryptCredentials<{ apiKey: string }>(stored).apiKey).toBe('secret-key');
  });

  it('fails to decrypt with a different key or tampered data', () => {
    const stored = encryptCredentials({ apiKey: 'k' });
    expect(() => decryptCredentials(stored.slice(0, -2) + 'AA')).toThrow();
    process.env.PAYMENT_CREDENTIALS_KEY = randomBytes(32).toString('base64');
    expect(() => decryptCredentials(stored)).toThrow();
  });

  it('requires a 32-byte key', () => {
    process.env.PAYMENT_CREDENTIALS_KEY = 'short';
    expect(() => encryptCredentials({})).toThrow(/32 bytes/);
  });
});
