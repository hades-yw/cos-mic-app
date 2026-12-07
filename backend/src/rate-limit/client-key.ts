import { isIPv4, isIPv6 } from 'node:net';

/**
 * The key a client is counted under. IPv4 is used as is. IPv6 is collapsed to its
 * /64 prefix, because one device or household normally controls a whole /64 and
 * can hop between addresses inside it for free; counting each address would make
 * the limit meaningless. IPv4-mapped IPv6 (::ffff:1.2.3.4) is treated as the IPv4
 * address it wraps.
 */
export function clientKey(ip: string | undefined): string {
  if (!ip) return 'unknown';
  const clean = ip.trim().replace(/%.+$/, ''); // drop a zone id such as %eth0
  const mapped = clean.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (mapped && isIPv4(mapped[1])) return mapped[1];
  if (isIPv4(clean)) return clean;
  if (!isIPv6(clean)) return clean.toLowerCase();

  const groups = expandIPv6(clean);
  return `${groups.slice(0, 4).join(':')}::/64`;
}

/** Eight 4-digit lowercase hex groups. */
function expandIPv6(ip: string): string[] {
  let text = ip.toLowerCase();
  // An embedded IPv4 tail (e.g. 64:ff9b::1.2.3.4) becomes two hex groups.
  const tail = text.match(/(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (tail) {
    const [a, b, c, d] = tail.slice(1).map(Number);
    text = text.replace(
      tail[0],
      `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`,
    );
  }
  const [head, rest] = text.split('::');
  const front = head ? head.split(':') : [];
  const back = rest === undefined ? [] : rest ? rest.split(':') : [];
  const fill = rest === undefined ? 0 : 8 - front.length - back.length;
  return [...front, ...Array<string>(Math.max(fill, 0)).fill('0'), ...back].map((g) => g.padStart(4, '0'));
}
