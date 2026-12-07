import { clientKey } from './client-key.js';

describe('clientKey', () => {
  it('leaves IPv4 alone', () => {
    expect(clientKey('203.0.113.7')).toBe('203.0.113.7');
  });

  it('counts every address in a /64 as one client', () => {
    const a = clientKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd');
    const b = clientKey('2001:db8:1:2::1');
    const c = clientKey('2001:0db8:0001:0002:0000:0000:0000:0009');
    expect(a).toBe(b);
    expect(b).toBe(c);
  });

  it('keeps different /64 networks apart', () => {
    expect(clientKey('2001:db8:1:2::1')).not.toBe(clientKey('2001:db8:1:3::1'));
    expect(clientKey('2001:db8:1:2::1')).not.toBe(clientKey('2001:db8:9:2::1'));
  });

  it('handles shorthand at the front, middle and end', () => {
    expect(clientKey('::1')).toBe('0000:0000:0000:0000::/64');
    expect(clientKey('2001:db8::')).toBe('2001:0db8:0000:0000::/64');
    expect(clientKey('2001:db8::1')).toBe(clientKey('2001:db8:0:0:5::1'));
  });

  it('reads IPv4-mapped IPv6 as the IPv4 address', () => {
    expect(clientKey('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(clientKey('::FFFF:203.0.113.7')).toBe('203.0.113.7');
  });

  it('ignores a zone id and letter case', () => {
    expect(clientKey('fe80::1%eth0')).toBe(clientKey('FE80::2'));
  });

  it('copes with an embedded IPv4 tail', () => {
    expect(clientKey('64:ff9b::192.0.2.33')).toBe('0064:ff9b:0000:0000::/64');
  });

  it('does not throw on missing or odd input', () => {
    expect(clientKey(undefined)).toBe('unknown');
    expect(clientKey('')).toBe('unknown');
    expect(clientKey('not-an-ip')).toBe('not-an-ip');
  });
});
