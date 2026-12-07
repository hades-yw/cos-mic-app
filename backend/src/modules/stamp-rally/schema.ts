import { sql } from 'drizzle-orm';
import {
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { user } from '../../db/auth-schema.js';
import { events, orders, participations, redeemables } from '../../db/schema.js';

/**
 * Tables owned by the stamp rally module (prefixed, never touched by core).
 * They reference core ids but core never reads them.
 */
export const stampRallyCards = pgTable(
  'stamp_rally_cards',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    /** Set when the rally is per order (cardScope = 'order'). */
    orderId: uuid('order_id').references(() => orders.id),
    /** The registered account the card belongs to. */
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    /** Secret in the card QR that station staff scan. */
    token: text('token').notNull().unique(),
    completedAt: timestamp('completed_at'),
    prizeRedeemableId: uuid('prize_redeemable_id').references(() => redeemables.id),
    prizeCollectedAt: timestamp('prize_collected_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('stamp_rally_cards_order').on(t.orderId),
    // Free-scope rallies: one card per account per event.
    uniqueIndex('stamp_rally_cards_user_event')
      .on(t.eventId, t.userId)
      .where(sql`${t.orderId} is null`),
  ],
);

export const stampRallyStamps = pgTable(
  'stamp_rally_stamps',
  {
    cardId: uuid('card_id')
      .notNull()
      .references(() => stampRallyCards.id, { onDelete: 'cascade' }),
    stationParticipationId: uuid('station_participation_id')
      .notNull()
      .references(() => participations.id),
    stampedBy: text('stamped_by').notNull(),
    stampedAt: timestamp('stamped_at').notNull().defaultNow(),
  },
  // One stamp per station per card.
  (t) => [primaryKey({ columns: [t.cardId, t.stationParticipationId] })],
);
