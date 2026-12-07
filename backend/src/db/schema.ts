import { sql } from 'drizzle-orm';
import { user } from './auth-schema.js';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const id = () => uuid('id').primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp('created_at').notNull().defaultNow();

/** Tenant. Owns events, staff and its own payment account. */
export const organizers = pgTable('organizers', {
  id: id(),
  name: text('name').notNull(),
  /** Matching Better Auth organization (members and roles live there). */
  authOrgId: text('auth_org_id').unique(),
  /** Which PaymentProvider adapter, plus encrypted credentials. */
  paymentProvider: text('payment_provider'),
  paymentCredentials: text('payment_credentials'),
  createdAt: createdAt(),
});

export const events = pgTable('events', {
  id: id(),
  organizerId: uuid('organizer_id')
    .notNull()
    .references(() => organizers.id),
  name: text('name').notNull(),
  /** 'store' = the organizer's standing merch shop: no dates that matter, never listed as an event. */
  kind: text('kind', { enum: ['event', 'store'] }).notNull().default('event'),
  dateStart: timestamp('date_start').notNull(),
  dateEnd: timestamp('date_end').notNull(),
  venue: text('venue'),
  currency: text('currency', { enum: ['MYR', 'SGD', 'CNY'] }).notNull(),
  status: text('status', { enum: ['draft', 'published', 'live', 'closed', 'cancelled'] })
    .notNull()
    .default('draft'),
  /** FeePolicy (see payments/fee-policy.ts). */
  feePolicy: jsonb('fee_policy').notNull().default({}),
  /** Refundable until `refundCutoff`, or non-refundable when null. */
  refundable: boolean('refundable').notNull().default(false),
  refundCutoff: timestamp('refund_cutoff'),
  /**
   * How many people to expect on one network. Scales the per-address request
   * limits: normal ~ a few hundred, large ~ a couple of thousand, massive more.
   */
  crowdLevel: text('crowd_level', { enum: ['normal', 'large', 'massive'] }).notNull().default('normal'),
  /** Unpaid orders one buyer contact may hold at once. Each holds stock for 15 minutes. */
  maxOpenOrders: integer('max_open_orders').notNull().default(3),
  createdAt: createdAt(),
});

/** Which modules are on for an event, and their per-event config. */
export const eventModules = pgTable(
  'event_modules',
  {
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    moduleKey: text('module_key').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    config: jsonb('config').notNull().default({}),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.moduleKey] })],
);

/** Persistent identity across events (cosplayer, vendor, activity host). */
export const profiles = pgTable('profiles', {
  id: id(),
  type: text('type', { enum: ['cosplayer', 'vendor', 'activity_host'] }).notNull(),
  displayName: text('display_name').notNull(),
  bio: text('bio'),
  photos: jsonb('photos').notNull().default([]),
  contactInfo: jsonb('contact_info').notNull().default({}),
  socialLinks: jsonb('social_links').notNull().default({}),
  createdAt: createdAt(),
});

export const participations = pgTable(
  'participations',
  {
    id: id(),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    profileId: uuid('profile_id')
      .notNull()
      .references(() => profiles.id),
    role: text('role', {
      enum: ['vendor', 'cosplayer', 'activity_host', 'sponsor'],
    }).notNull(),
    boothLocation: text('booth_location'),
    status: text('status', { enum: ['draft', 'confirmed'] })
      .notNull()
      .default('draft'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('participations_event_profile_role').on(t.eventId, t.profileId, t.role)],
);

/**
 * Sellable item: merch or ticket. `participationId` null = general event
 * ticket. Meet & greet slots are a separate entity (to come).
 */
export const listings = pgTable('listings', {
  id: id(),
  eventId: uuid('event_id')
    .notNull()
    .references(() => events.id, { onDelete: 'cascade' }),
  participationId: uuid('participation_id').references(() => participations.id),
  /** meet_greet listings are created by the meet & greet module, one per slot. */
  type: text('type', { enum: ['merch', 'ticket', 'meet_greet'] }).notNull(),
  name: text('name').notNull(),
  description: text('description'),
  photo: text('photo'),
  /** Minor units. */
  price: integer('price').notNull(),
  stockQty: integer('stock_qty').notNull(),
  /** False once withdrawn from sale (e.g. a cancelled slot). Never orderable again. */
  active: boolean('active').notNull().default(true),
  /** Set for time-bound items (meet & greet slots). An order can't hold two that overlap. */
  startsAt: timestamp('starts_at'),
  endsAt: timestamp('ends_at'),
  createdAt: createdAt(),
});

/** Money is integer minor units. Totals are fixed at creation. */
export const orders = pgTable(
  'orders',
  {
    id: id(),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id),
    /** The account that bought it. Every order belongs to a signed-in user; null only if that account was deleted. */
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    /** The account's email at the time, so receipts and refunds don't depend on the account. Replaced with a placeholder when erased. */
    buyerContact: text('buyer_contact').notNull(),
    contactErasedAt: timestamp('contact_erased_at'),
    /** Minor units already returned, for partial refunds (e.g. one cancelled slot in a mixed order). */
    refundedAmount: integer('refunded_amount').notNull().default(0),
    items: jsonb('items').notNull(),
    subtotal: integer('subtotal').notNull(),
    fee: integer('fee').notNull().default(0),
    total: integer('total').notNull(),
    paymentMethod: text('payment_method'),
    /** Provider's payment request id (set at checkout). */
    paymentProviderRef: text('payment_provider_ref'),
    /** Provider's payment id, needed to refund (set when paid). */
    paymentId: text('payment_id'),
    /**
     * expired: unpaid past `expiresAt`, stock released.
     * refund_required: paid after expiry and stock was gone; needs a refund.
     * refunding: a whole-order refund is in flight (claimed before the provider
     * is called). Stuck here means the provider's answer is unknown: check it by hand.
     */
    paymentStatus: text('payment_status', {
      enum: ['pending', 'paid', 'failed', 'refunded', 'expired', 'refund_required', 'refunding'],
    })
      .notNull()
      .default('pending'),
    /** When the order was last claimed for a whole-order refund. */
    refundClaimedAt: timestamp('refund_claimed_at'),
    /** Unpaid orders hold stock only until this time. */
    expiresAt: timestamp('expires_at')
      .notNull()
      .default(sql`now() + interval '15 minutes'`),
    createdAt: createdAt(),
  },
  (t) => [index('orders_user_idx').on(t.userId)],
);

/** Anything staff or a booth scanner can validate. */
export const redeemables = pgTable('redeemables', {
  id: id(),
  eventId: uuid('event_id')
    .notNull()
    .references(() => events.id),
  orderId: uuid('order_id').references(() => orders.id),
  /** Module that issued it, or 'core' (entry tickets, merch pickup). */
  issuerModule: text('issuer_module').notNull().default('core'),
  kind: text('kind').notNull(),
  /** What the scanner shows staff: listing name, qty, etc. */
  payload: jsonb('payload').notNull().default({}),
  qrValue: text('qr_value').notNull().unique(),
  status: text('status', { enum: ['valid', 'redeemed', 'void'] })
    .notNull()
    .default('valid'),
  redeemedAt: timestamp('redeemed_at'),
  redeemedBy: text('redeemed_by'),
  createdAt: createdAt(),
});

/** All-zero id used for blocks that aren't tied to one event (sign-in pages, public lists). */
export const NO_EVENT = '00000000-0000-0000-0000-000000000000';

/**
 * Requests the rate limiter or the open-order cap turned away, counted per hour.
 * Holds no addresses: `clientHash` is a short salted hash that changes daily, kept
 * only to tell "one client hammering" from "many different people blocked".
 * Rows are deleted after BLOCK_RETENTION_DAYS (default 7).
 */
export const rateLimitBlocks = pgTable(
  'rate_limit_blocks',
  {
    eventId: uuid('event_id').notNull().default(NO_EVENT),
    /** order | buyer | public | staff | open_orders */
    tier: text('tier').notNull(),
    hour: timestamp('hour').notNull(),
    clientHash: text('client_hash').notNull(),
    count: integer('count').notNull().default(0),
  },
  (t) => [uniqueIndex('rate_limit_blocks_key').on(t.eventId, t.tier, t.hour, t.clientHash)],
);
