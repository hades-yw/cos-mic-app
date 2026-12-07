import { Redis } from 'ioredis';

export interface Hit {
  /** Requests so far in this window, including this one. */
  count: number;
  /** Seconds until the window resets. */
  ttl: number;
}

export interface RateLimitStore {
  hit(key: string, windowSec: number): Promise<Hit>;
}

/** One process only. Fine for development and a single server. */
export class MemoryStore implements RateLimitStore {
  private readonly windows = new Map<string, { count: number; expiresAt: number }>();
  private sweeper?: NodeJS.Timeout;

  constructor() {
    this.sweeper = setInterval(() => {
      const now = Date.now();
      for (const [key, w] of this.windows) if (w.expiresAt <= now) this.windows.delete(key);
    }, 60_000);
    this.sweeper.unref();
  }

  async hit(key: string, windowSec: number): Promise<Hit> {
    const now = Date.now();
    let w = this.windows.get(key);
    if (!w || w.expiresAt <= now) {
      w = { count: 0, expiresAt: now + windowSec * 1000 };
      this.windows.set(key, w);
    }
    w.count++;
    return { count: w.count, ttl: Math.max(1, Math.ceil((w.expiresAt - now) / 1000)) };
  }
}

/** Shared by every API instance. */
export class RedisStore implements RateLimitStore {
  private readonly redis: Redis;

  constructor(url: string) {
    // Fail fast instead of queueing requests behind a dead Redis.
    this.redis = new Redis(url, { maxRetriesPerRequest: 1, enableOfflineQueue: false, lazyConnect: false });
    this.redis.on('error', () => {});
  }

  async hit(key: string, windowSec: number): Promise<Hit> {
    const [count, ttl] = (await this.redis.eval(
      `local c = redis.call('INCR', KEYS[1])
       if c == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
       return { c, redis.call('TTL', KEYS[1]) }`,
      1,
      key,
      windowSec,
    )) as [number, number];
    return { count, ttl: ttl > 0 ? ttl : windowSec };
  }
}
