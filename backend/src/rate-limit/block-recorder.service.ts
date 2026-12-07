import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { lt, sql } from 'drizzle-orm';
import { DB, type Db } from '../db/db.module.js';
import { NO_EVENT, rateLimitBlocks } from '../db/schema.js';

const FLUSH_MS = Number(process.env.BLOCK_FLUSH_MS ?? 10_000);
const CLEANUP_MS = Number(process.env.BLOCK_CLEANUP_MS ?? 60 * 60 * 1000);
const RETENTION_DAYS = Number(process.env.BLOCK_RETENTION_DAYS ?? 7);

export interface Block {
  eventId?: string;
  tier: string;
  /** Who was blocked, as the rate limiter keyed them. Hashed before it is stored. */
  who: string;
}

/**
 * Counts what the limiter refuses, so an organizer can tell whether real buyers
 * are being caught. Counts are held in memory and written in batches: a flood of
 * blocked requests is exactly when we must not add a database write to each one.
 */
@Injectable()
export class BlockRecorder implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(BlockRecorder.name);
  private pending = new Map<string, { block: Required<Omit<Block, 'who'>> & { clientHash: string; hour: Date }; count: number }>();
  private flusher?: NodeJS.Timeout;
  private cleaner?: NodeJS.Timeout;

  constructor(@Inject(DB) private readonly db: Db) {}

  onModuleInit(): void {
    this.flusher = setInterval(() => void this.flush(), FLUSH_MS);
    this.cleaner = setInterval(() => void this.cleanup(), CLEANUP_MS);
    this.flusher.unref();
    this.cleaner.unref();
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.flusher);
    clearInterval(this.cleaner);
    await this.flush();
  }

  record({ eventId, tier, who }: Block): void {
    const hour = new Date();
    hour.setMinutes(0, 0, 0);
    const clientHash = this.hash(who, hour);
    const event = eventId ?? NO_EVENT;
    const key = `${event}|${tier}|${hour.getTime()}|${clientHash}`;
    const hit = this.pending.get(key);
    if (hit) hit.count++;
    else this.pending.set(key, { block: { eventId: event, tier, clientHash, hour }, count: 1 });
  }

  /** Salted and rotated daily, so it can't be reversed to an address or followed across days. */
  private hash(who: string, at: Date): string {
    const salt = process.env.RATE_LIMIT_SALT ?? process.env.BETTER_AUTH_SECRET ?? '';
    return createHash('sha256').update(`${salt}:${at.toISOString().slice(0, 10)}:${who}`).digest('hex').slice(0, 12);
  }

  async flush(): Promise<void> {
    if (this.pending.size === 0) return;
    const batch = [...this.pending.values()];
    this.pending = new Map();
    try {
      await this.db
        .insert(rateLimitBlocks)
        .values(batch.map(({ block, count }) => ({ ...block, count })))
        .onConflictDoUpdate({
          target: [rateLimitBlocks.eventId, rateLimitBlocks.tier, rateLimitBlocks.hour, rateLimitBlocks.clientHash],
          set: { count: sql`${rateLimitBlocks.count} + excluded.count` },
        });
    } catch (e) {
      // Statistics only: never let a failed write affect requests. Put the counts back to retry.
      this.log.error('Could not save blocked-request counts', e);
      for (const { block, count } of batch) {
        const key = `${block.eventId}|${block.tier}|${block.hour.getTime()}|${block.clientHash}`;
        const hit = this.pending.get(key);
        if (hit) hit.count += count;
        else this.pending.set(key, { block, count });
      }
    }
  }

  async cleanup(now: Date = new Date()): Promise<void> {
    const cutoff = new Date(now.getTime() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
    try {
      await this.db.delete(rateLimitBlocks).where(lt(rateLimitBlocks.hour, cutoff));
    } catch (e) {
      this.log.error('Could not clear old blocked-request counts', e);
    }
  }
}
