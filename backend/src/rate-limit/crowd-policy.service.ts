import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Request } from 'express';
import { DB, type Db } from '../db/db.module.js';
import { events, orders } from '../db/schema.js';
import { CROWD_MULTIPLIER, type CrowdLevel } from './tiers.js';

const TTL_MS = 30_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * How much room an event's crowd needs. Looks the event up from the route
 * (/events/:id, module routes, or /orders/:id) and remembers it briefly, so a
 * busy gate doesn't add a query to every request.
 */
@Injectable()
export class CrowdPolicy {
  private readonly cache = new Map<string, { eventId?: string; multiplier: number; expiresAt: number }>();

  constructor(@Inject(DB) private readonly db: Db) {}

  /** The event a request belongs to (if its route says) and how much room that event's crowd needs. */
  async resolve(req: Request): Promise<{ eventId?: string; multiplier: number }> {
    const route = `${req.baseUrl ?? ''}${req.path ?? ''}`;
    const params = (req.params ?? {}) as Record<string, string | undefined>;
    let key: string | undefined;
    if (params.eventId && UUID.test(params.eventId)) key = `event:${params.eventId}`;
    else if (route.startsWith('/events/') && params.id && UUID.test(params.id)) key = `event:${params.id}`;
    else if (route.startsWith('/orders/') && params.id && UUID.test(params.id)) key = `order:${params.id}`;
    if (!key) return { multiplier: 1 };

    const hit = this.cache.get(key);
    if (hit && hit.expiresAt > Date.now()) return hit;
    let multiplier = 1;
    let eventId: string | undefined;
    try {
      const id = key.split(':')[1];
      const [row] = key.startsWith('event:')
        ? await this.db.select({ level: events.crowdLevel, eventId: events.id }).from(events).where(eq(events.id, id))
        : await this.db
            .select({ level: events.crowdLevel, eventId: events.id })
            .from(orders)
            .innerJoin(events, eq(events.id, orders.eventId))
            .where(eq(orders.id, id));
      if (row) {
        multiplier = CROWD_MULTIPLIER[row.level as CrowdLevel] ?? 1;
        eventId = row.eventId;
      }
    } catch {
      // A lookup failure must never block a request.
    }
    if (this.cache.size > 5000) this.cache.clear();
    const result = { eventId, multiplier, expiresAt: Date.now() + TTL_MS };
    this.cache.set(key, result);
    return result;
  }
}
