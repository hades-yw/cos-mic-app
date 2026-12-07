/**
 * Offline gate scanning. The device downloads the event's signed codes before
 * doors open, checks signatures locally with the server's public key, and
 * queues scans to upload when the network is back.
 */

export interface OfflineItem {
  code: string;
  kind: string;
  name?: string;
  qty?: number;
  status: "valid" | "redeemed" | "void";
  redeemedAt: string | null;
}

export interface OfflineSet {
  publicKey: string;
  eventId: string;
  generatedAt: string;
  items: OfflineItem[];
}

export interface QueuedScan {
  code: string;
  scannedAt: string;
}

export type SyncResult = {
  code: string;
  result: "accepted" | "already_redeemed" | "void" | "unknown";
  firstScannedAt?: string;
};

export type LocalVerdict =
  | { ok: true; item: OfflineItem }
  | {
      ok: false;
      reason: "forged" | "not_downloaded" | "used" | "void" | "wrong_event";
      item?: OfflineItem;
    };

const setKey = (eventId: string) => `cosmic.offline.set.${eventId}`;
const queueKey = (eventId: string) => `cosmic.offline.queue.${eventId}`;

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const loadSet = (eventId: string) => read<OfflineSet>(setKey(eventId));
export const saveSet = (set: OfflineSet) => write(setKey(set.eventId), set);
export const loadQueue = (eventId: string) => read<QueuedScan[]>(queueKey(eventId)) ?? [];
export const saveQueue = (eventId: string, q: QueuedScan[]) => write(queueKey(eventId), q);

const KINDS = ["entry_ticket", "merch_pickup", "meet_greet_pass", "stamp_prize"];

/** Ed25519 in WebCrypto: Chrome 137+, Safari 17+, Firefox 129+. */
export function canVerifyOffline(): boolean {
  return typeof crypto !== "undefined" && !!crypto.subtle;
}

function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(s.length / 4) * 4, "=");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function signatureValid(set: OfflineSet, code: string, kind: string): Promise<boolean> {
  const [token, sig] = code.split(".");
  if (!token || !sig) return false;
  try {
    const key = await crypto.subtle.importKey("raw", b64urlToBytes(set.publicKey), { name: "Ed25519" }, false, [
      "verify",
    ]);
    return await crypto.subtle.verify(
      "Ed25519",
      key,
      b64urlToBytes(sig),
      new TextEncoder().encode(`${token}|${set.eventId}|${kind}`),
    );
  } catch {
    return false;
  }
}

/**
 * Check a code against the downloaded set. On success it is marked redeemed
 * locally and queued for upload, so a second scan on this device is refused.
 */
export async function scanOffline(set: OfflineSet, code: string): Promise<LocalVerdict> {
  const item = set.items.find((i) => i.code === code);
  if (!item) {
    // Not in our list: genuine but issued after the download, or forged.
    for (const kind of KINDS) {
      if (await signatureValid(set, code, kind)) return { ok: false, reason: "not_downloaded" };
    }
    return { ok: false, reason: "forged" };
  }
  // The signature is checked even for known codes, so a tampered download can't pass.
  if (!(await signatureValid(set, code, item.kind))) return { ok: false, reason: "forged" };
  if (item.status === "void") return { ok: false, reason: "void", item };
  if (item.status === "redeemed") return { ok: false, reason: "used", item };

  const scannedAt = new Date().toISOString();
  item.status = "redeemed";
  item.redeemedAt = scannedAt;
  saveSet(set);
  saveQueue(set.eventId, [...loadQueue(set.eventId), { code, scannedAt }]);
  return { ok: true, item };
}
