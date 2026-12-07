import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/** AES-256-GCM key from env: 32 random bytes, base64. */
function key(): Buffer {
  const raw = process.env.PAYMENT_CREDENTIALS_KEY;
  const buf = raw ? Buffer.from(raw, 'base64') : undefined;
  if (!buf || buf.length !== 32) {
    throw new Error('PAYMENT_CREDENTIALS_KEY must be 32 bytes, base64 encoded');
  }
  return buf;
}

/** Encrypts organizer payment credentials for storage. Output: iv.tag.data (base64). */
export function encryptCredentials(value: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
}

export function decryptCredentials<T>(stored: string): T {
  const [iv, tag, data] = stored.split('.').map((p) => Buffer.from(p, 'base64'));
  const decipher = createDecipheriv('aes-256-gcm', key(), iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(data), decipher.final()]);
  return JSON.parse(plain.toString('utf8')) as T;
}
