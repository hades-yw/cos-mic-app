import { MemoryStore } from './rate-limit.store.js';
import { CROWD_MULTIPLIER, tierConfig } from './tiers.js';

describe('MemoryStore', () => {
  it('counts hits per key within a window', async () => {
    const store = new MemoryStore();
    expect((await store.hit('a', 60)).count).toBe(1);
    expect((await store.hit('a', 60)).count).toBe(2);
    expect((await store.hit('b', 60)).count).toBe(1);
  });

  it('reports the seconds left in the window', async () => {
    const store = new MemoryStore();
    const { ttl } = await store.hit('a', 60);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(60);
  });

  it('starts a fresh window once the old one has passed', async () => {
    vi.useFakeTimers();
    const store = new MemoryStore();
    await store.hit('a', 1);
    await store.hit('a', 1);
    vi.advanceTimersByTime(1500);
    expect((await store.hit('a', 1)).count).toBe(1);
    vi.useRealTimers();
  });
});

describe('tiers', () => {
  it('suits a few hundred people on one network by default', () => {
    expect(tierConfig('order').max).toBe(10);
    expect(tierConfig('staff').by).toBe('user');
  });

  it('can be raised from the environment', () => {
    process.env.RATE_LIMIT_ORDER = '40';
    expect(tierConfig('order').max).toBe(40);
    delete process.env.RATE_LIMIT_ORDER;
  });

  it('ignores a nonsense override', () => {
    process.env.RATE_LIMIT_BUYER = 'lots';
    expect(tierConfig('buyer').max).toBe(30);
    delete process.env.RATE_LIMIT_BUYER;
  });

  it('scales up for bigger crowds', () => {
    expect(CROWD_MULTIPLIER.normal).toBe(1);
    expect(CROWD_MULTIPLIER.large).toBeGreaterThan(CROWD_MULTIPLIER.normal);
    expect(CROWD_MULTIPLIER.massive).toBeGreaterThan(CROWD_MULTIPLIER.large);
  });
});
