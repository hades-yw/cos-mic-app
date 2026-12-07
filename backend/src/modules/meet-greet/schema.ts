import { sql } from 'drizzle-orm';
import { integer, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';
import { events, listings, participations } from '../../db/schema.js';

/**
 * Timing for a meet & greet slot. The slot is also a listing (listingId), whose
 * stock is the remaining capacity, so booking, payment and refunds are the
 * platform's normal order flow.
 */
export const meetGreetSlots = pgTable('meet_greet_slots', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  eventId: uuid('event_id')
    .notNull()
    .references(() => events.id, { onDelete: 'cascade' }),
  participationId: uuid('participation_id')
    .notNull()
    .references(() => participations.id),
  listingId: uuid('listing_id')
    .notNull()
    .unique()
    .references(() => listings.id),
  startsAt: timestamp('starts_at').notNull(),
  endsAt: timestamp('ends_at').notNull(),
  capacity: integer('capacity').notNull(),
  cancelledAt: timestamp('cancelled_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});
