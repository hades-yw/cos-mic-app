import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DB, type Db } from '../../db/db.module.js';
import { listings } from '../../db/schema.js';

type Executor = Pick<Db, 'insert' | 'update'>;

export interface CreateListingInput {
  eventId: string;
  participationId?: string;
  type: 'merch' | 'ticket' | 'meet_greet';
  name: string;
  description?: string;
  /** Minor units. */
  price: number;
  stockQty: number;
  /** For time-bound items. Orders refuse two that overlap. */
  startsAt?: Date;
  endsAt?: Date;
}

/**
 * Platform API for modules: "put something on sale". The item then goes through
 * the normal cart, atomic stock check, payment, expiry, refund and QR flow, so
 * a module never reimplements any of that.
 */
@Injectable()
export class ListingsApi {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Withdraws a listing from sale for good; held stock coming back cannot reopen it. */
  async deactivate(listingId: string, executor: Executor = this.db) {
    const [row] = await executor
      .update(listings)
      .set({ active: false })
      .where(eq(listings.id, listingId))
      .returning();
    return row;
  }

  async create(input: CreateListingInput, executor: Executor = this.db) {
    const [row] = await executor.insert(listings).values(input).returning();
    return row;
  }
}
