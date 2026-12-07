import {
  createHash,
  createPrivateKey,
  createPublicKey,
  randomBytes,
  sign,
  verify,
  type KeyObject,
} from 'node:crypto';

/**
 * Signed QR codes: `<token>.<signature>`, Ed25519 over `token|eventId|kind`.
 * A scanner that holds only the public key can tell a genuine code from a
 * forged one with no network. Whether the code was already used is a separate
 * question, answered by the event's offline set and settled on sync.
 */

// PKCS8 prefix for an Ed25519 private key; a 32-byte seed follows.
const PKCS8_ED25519_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

let cached: { priv: KeyObject; pub: KeyObject } | undefined;

function keys() {
  if (cached) return cached;
  const secret = process.env.REDEEMABLE_SIGNING_SEED ?? process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error('REDEEMABLE_SIGNING_SEED (or BETTER_AUTH_SECRET) is not set');
  const seed = createHash('sha256').update(`redeemable-signing:${secret}`).digest();
  const priv = createPrivateKey({
    key: Buffer.concat([PKCS8_ED25519_PREFIX, seed]),
    format: 'der',
    type: 'pkcs8',
  });
  cached = { priv, pub: createPublicKey(priv) };
  return cached;
}

const message = (token: string, eventId: string, kind: string) =>
  Buffer.from(`${token}|${eventId}|${kind}`);

export function signedCode(eventId: string, kind: string): string {
  const token = randomBytes(18).toString('base64url');
  const sig = sign(null, message(token, eventId, kind), keys().priv).toString('base64url');
  return `${token}.${sig}`;
}

export function verifyCode(code: string, eventId: string, kind: string): boolean {
  const [token, sig] = code.split('.');
  if (!token || !sig) return false;
  return verify(null, message(token, eventId, kind), keys().pub, Buffer.from(sig, 'base64url'));
}

/** Raw 32-byte public key, base64url. Scanners import it with WebCrypto. */
export function publicKeyRaw(): string {
  const der = keys().pub.export({ format: 'der', type: 'spki' });
  return der.subarray(der.length - 32).toString('base64url');
}
