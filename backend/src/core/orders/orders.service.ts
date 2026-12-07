import {
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { DB, type Db } from '../../db/db.module.js';
import { events, listings, orders, redeemables } from '../../db/schema.js';
import {
  calculateOrderTotals,
  feePolicySchema,
} from '../../payments/fee-policy.js';
import { BlockRecorder } from '../../rate-limit/block-recorder.service.js';
import { publicKeyRaw, signedCode } from '../../platform/redeemables/signing.js';
import { refundEligibility } from '../../payments/refund-policy.js';
import { appUrl, sendMailSafely } from '../../mail/mailer.js';
import { orderPaidMail } from '../../mail/templates.js';
import { PlatformEvents } from '../../platform/events/platform-events.service.js';

/** Who is buying. Orders always belong to a signed-in account; there is no guest checkout. */
export interface Buyer {
  userId: string;
  email: string;
}

export const createOrderSchema = z.object({
  paymentMethod: z.string().min(1),
  items: z
    .array(z.object({ listingId: z.uuid(), qty: z.number().int().positive() }))
    .min(1),
});

export interface RedeemInput {
  staffId: string;
  /** The event the scanner is working. A code for another event is rejected. */
  eventId?: string;
  /** When the scan happened, for scans queued offline. Defaults to now. */
  at?: Date;
}

export interface OrderItem {
  listingId: string;
  name: string;
  type: 'merch' | 'ticket' | 'meet_greet';
  qty: number;
  unitPrice: number;
  /** Product image, copied from the listing when the order is made. */
  photo?: string | null;
  /** Set once this line was refunded on its own (e.g. its slot was cancelled). */
  refunded?: boolean;
}

const CODE_KIND = {
  ticket: 'entry_ticket',
  meet_greet: 'meet_greet_pass',
  merch: 'merch_pickup',
} as const;

/** How long an unpaid order holds its stock. */
export const ORDER_TTL_MS = 15 * 60 * 1000;
/** A `refunding` claim older than this may be claimed again by an operator. */
const REFUND_STALE_MS = 10 * 60 * 1000;
const SWEEP_INTERVAL_MS =
  Number(process.env.ORDER_SWEEP_INTERVAL_MS) || 60 * 1000;

/** How long buyer contact details are kept after an event ends. PDPA / PIPL: no longer than needed. */
export const RETENTION_DAYS = Number(process.env.ORDER_RETENTION_DAYS ?? 90);
const RETENTION_INTERVAL_MS = Number(process.env.RETENTION_INTERVAL_MS ?? 60 * 60 * 1000);
export const ERASED_CONTACT = '[deleted]';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

@Injectable()
export class OrdersService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(OrdersService.name);
  private sweeper?: NodeJS.Timeout;
  private retention?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly bus: PlatformEvents,
    private readonly blocks: BlockRecorder,
  ) {}

  onModuleInit(): void {
    if (process.env.DISABLE_ORDER_SWEEPER !== 'true') {
      this.sweeper = setInterval(() => {
        this.runOnce(7101, () => this.expireOverdue()).catch((e) =>
          this.log.error('Order sweep failed', e),
        );
      }, SWEEP_INTERVAL_MS);
      this.sweeper.unref();
    }

    if (process.env.DISABLE_RETENTION_JOB !== 'true') {
      this.retention = setInterval(() => {
        this.runOnce(7102, () => this.eraseExpiredContacts()).catch((e) =>
          this.log.error('Retention job failed', e),
        );
      }, RETENTION_INTERVAL_MS);
      this.retention.unref();
    }
  }

  /**
   * Runs a job on one API server at a time. Every process ticks, but only the
   * one that takes the Postgres lock does the work; the others skip this round.
   */
  private async runOnce(lockId: number, job: () => Promise<unknown>): Promise<void> {
    await this.db.transaction(async (tx) => {
      const res = await tx.execute(sql`select pg_try_advisory_xact_lock(${lockId}) as got`);
      const got = (res.rows ?? res)[0] as { got: boolean } | undefined;
      if (got?.got) await job();
    });
  }

  onModuleDestroy(): void {
    clearInterval(this.sweeper);
    clearInterval(this.retention);
  }

  /**
   * One conditional UPDATE per listing (check and decrement in a single
   * statement), so concurrent buyers can never oversell. Throws, leaving the
   * caller's transaction to roll back, if any line is unavailable.
   */
  /**
   * One buyer can't sit on more than a few unpaid orders: each holds stock for
   * 15 minutes, so unlimited orders would let one person tie up a sell-out. The
   * lock makes two simultaneous requests count each other.
   */
  private async assertUnderOpenOrderCap(tx: Tx, event: typeof events.$inferSelect, userId: string) {
    const who = userId;
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${event.id}:${who}`}))`);
    const [{ open }] = await tx
      .select({ open: sql<number>`count(*)::int` })
      .from(orders)
      .where(
        and(
          eq(orders.eventId, event.id),
          eq(orders.userId, who),
          eq(orders.paymentStatus, 'pending'),
          gte(orders.expiresAt, new Date()),
        ),
      );
    if (open >= event.maxOpenOrders) {
      this.blocks.record({ eventId: event.id, tier: 'open_orders', who });
      throw new HttpException(
        `You already have ${open} unpaid order${open === 1 ? '' : 's'}. Pay for them, or wait for them to expire, before starting another.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  /** Two time-bound items (meet & greet slots) in one order can't clash: one person can't be in both. */
  private async assertNoOverlaps(eventId: string, listingIds: string[]) {
    const timed = await this.db
      .select({ name: listings.name, startsAt: listings.startsAt, endsAt: listings.endsAt })
      .from(listings)
      .where(
        and(
          eq(listings.eventId, eventId),
          inArray(listings.id, listingIds),
          isNotNull(listings.startsAt),
          isNotNull(listings.endsAt),
        ),
      )
      .orderBy(listings.startsAt);
    let latest: (typeof timed)[number] | undefined;
    for (const t of timed) {
      if (latest && t.startsAt! < latest.endsAt!) {
        throw new ConflictException(`"${latest.name}" and "${t.name}" overlap. Pick one of them.`);
      }
      if (!latest || t.endsAt! > latest.endsAt!) latest = t;
    }
  }

  private async reserveStock(
    tx: Tx,
    eventId: string,
    wanted: [listingId: string, qty: number][],
  ): Promise<OrderItem[]> {
    const items: OrderItem[] = [];
    for (const [listingId, qty] of wanted) {
      const [row] = await tx
        .update(listings)
        .set({ stockQty: sql`${listings.stockQty} - ${qty}` })
        .where(
          and(
            eq(listings.id, listingId),
            eq(listings.eventId, eventId),
            eq(listings.active, true),
            gte(listings.stockQty, qty),
          ),
        )
        .returning();
      if (!row) {
        throw new ConflictException(
          `Listing ${listingId} unavailable or out of stock`,
        );
      }
      items.push({
        listingId,
        name: row.name,
        type: row.type,
        qty,
        unitPrice: row.price,
        photo: row.photo,
      });
    }
    return items;
  }

  private async releaseStock(tx: Tx, items: OrderItem[]): Promise<void> {
    for (const { listingId, qty } of items) {
      await tx
        .update(listings)
        .set({ stockQty: sql`${listings.stockQty} + ${qty}` })
        .where(eq(listings.id, listingId));
    }
  }

  /** Creates a pending order that holds stock for ORDER_TTL_MS. */
  async create(eventId: string, input: z.infer<typeof createOrderSchema>, buyer: Buyer) {
    const [event] = await this.db
      .select()
      .from(events)
      .where(eq(events.id, eventId));
    if (!event) throw new NotFoundException(`Event ${eventId} not found`);
    if (event.status !== 'published' && event.status !== 'live') {
      throw new ConflictException('Event is not open for orders');
    }

    // Merge duplicates and lock in a stable order to avoid deadlocks.
    const qtyByListing = new Map<string, number>();
    for (const i of input.items) {
      qtyByListing.set(
        i.listingId,
        (qtyByListing.get(i.listingId) ?? 0) + i.qty,
      );
    }
    const wanted = [...qtyByListing].sort(([a], [b]) => a.localeCompare(b));
    await this.assertNoOverlaps(eventId, wanted.map(([id]) => id));

    return this.db.transaction(async (tx) => {
      await this.assertUnderOpenOrderCap(tx, event, buyer.userId);
      const items = await this.reserveStock(tx, eventId, wanted);
      const subtotal = items.reduce((sum, i) => sum + i.unitPrice * i.qty, 0);
      const totals = calculateOrderTotals(
        subtotal,
        input.paymentMethod,
        feePolicySchema.parse(event.feePolicy),
      );
      const [order] = await tx
        .insert(orders)
        .values({
          eventId,
          userId: buyer.userId,
          buyerContact: buyer.email,
          items,
          paymentMethod: input.paymentMethod,
          expiresAt: new Date(Date.now() + ORDER_TTL_MS),
          ...totals,
        })
        .returning();
      return order;
    });
  }

  /** 404 unless the order is this account's: other people's orders must not even look like they exist. */
  async assertOwner(id: string, userId: string) {
    const [row] = await this.db.select({ userId: orders.userId }).from(orders).where(eq(orders.id, id));
    if (!row || row.userId !== userId) throw new NotFoundException(`Order ${id} not found`);
  }

  async getOwned(id: string, userId: string) {
    await this.assertOwner(id, userId);
    return this.get(id);
  }

  /** This account's orders, newest first. */
  async listForUser(userId: string) {
    return this.db
      .select({
        id: orders.id,
        eventId: orders.eventId,
        eventName: events.name,
        currency: events.currency,
        total: orders.total,
        refundedAmount: orders.refundedAmount,
        paymentStatus: orders.paymentStatus,
        items: orders.items,
        expiresAt: orders.expiresAt,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .innerJoin(events, eq(events.id, orders.eventId))
      .where(eq(orders.userId, userId))
      .orderBy(desc(orders.createdAt))
      .limit(100);
  }

  async get(id: string) {
    const [order] = await this.db
      .select()
      .from(orders)
      .where(eq(orders.id, id));
    if (!order) throw new NotFoundException(`Order ${id} not found`);
    const codes = await this.db
      .select()
      .from(redeemables)
      .where(eq(redeemables.orderId, id));
    const [event] = await this.db
      .select()
      .from(events)
      .where(eq(events.id, order.eventId));
    return {
      ...order,
      eventName: event.name,
      currency: event.currency,
      redeemables: codes,
      refund: refundEligibility(order, event, codes),
    };
  }

  /**
   * Expires unpaid orders past their deadline and returns their stock. The
   * UPDATE ... RETURNING claims each order once, so overlapping sweeps (or
   * several server instances) never release the same stock twice.
   */
  async expireOverdue(): Promise<number> {
    return this.db.transaction(async (tx) => {
      const expired = await tx
        .update(orders)
        .set({ paymentStatus: 'expired' })
        .where(
          and(
            eq(orders.paymentStatus, 'pending'),
            lt(orders.expiresAt, new Date()),
          ),
        )
        .returning();
      for (const order of expired) {
        await this.releaseStock(tx, order.items as OrderItem[]);
      }
      if (expired.length)
        this.log.log(`Expired ${expired.length} unpaid order(s)`);
      return expired.length;
    });
  }

  /**
   * Called by the payment webhook. Idempotent: a repeated webhook issues no
   * second set of codes. If payment lands after the order expired, stock is
   * reserved again; if it is gone the order is flagged `refund_required`.
   */
  async markPaid(orderId: string, paymentId?: string) {
    let becamePaid = false;
    await this.db.transaction(async (tx) => {
      // Row lock serializes this against the expiry sweep and duplicate webhooks.
      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .for('update');
      if (!order) return;
      if (
        order.paymentStatus !== 'pending' &&
        order.paymentStatus !== 'expired'
      )
        return;

      if (order.paymentStatus === 'expired') {
        try {
          // Savepoint: a partial reservation is undone if any line fails.
          await tx.transaction((sp) =>
            this.reserveStock(
              sp,
              order.eventId,
              (order.items as OrderItem[]).map((i) => [i.listingId, i.qty]),
            ),
          );
        } catch (e) {
          if (!(e instanceof ConflictException)) throw e;
          await tx
            .update(orders)
            .set({ paymentStatus: 'refund_required', paymentId })
            .where(eq(orders.id, orderId));
          this.log.warn(
            `Order ${orderId} paid after expiry with no stock: refund required`,
          );
          return;
        }
      }

      await tx
        .update(orders)
        .set({ paymentStatus: 'paid', paymentId })
        .where(eq(orders.id, orderId));
      becamePaid = true;

      // Tickets and meet & greet passes get one code per person; merch one code per line.
      const codes = (order.items as OrderItem[]).flatMap((item) =>
        item.type === 'merch'
          ? [{ item, qty: item.qty }]
          : Array.from({ length: item.qty }, () => ({ item, qty: 1 })),
      );
      await tx.insert(redeemables).values(
        codes.map(({ item, qty }) => ({
          eventId: order.eventId,
          orderId: order.id,
          kind: CODE_KIND[item.type],
          payload: { listingId: item.listingId, name: item.name, qty, photo: item.photo ?? null },
          qrValue: signedCode(order.eventId, CODE_KIND[item.type]),
        })),
      );
    });
    // Read after commit so the response includes the issued codes (404 if unknown).
    const result = await this.get(orderId);
    // Only the call that actually moved the order to paid announces it.
    if (becamePaid) {
      this.bus.emit('order.paid', { orderId, eventId: result.eventId });
      // Buyers who close the tab would otherwise lose their codes. Phone numbers get no message yet.
      if (result.buyerContact.includes('@')) {
        sendMailSafely(
          orderPaidMail(result.buyerContact, result.eventName, `${appUrl()}/orders/${orderId}`),
        );
      }
    }
    return result;
  }

  /**
   * Step 1 of a whole-order refund: flips the order to `refunding` in one locked
   * step, so only one caller reaches the provider. An order stuck in `refunding`
   * for REFUND_STALE_MS can be claimed again (an operator retrying after checking
   * the provider). Returns the status to restore if the provider refuses.
   */
  async claimRefund(orderId: string) {
    return this.db.transaction(async (tx) => {
      const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for('update');
      if (!order) throw new NotFoundException(`Order ${orderId} not found`);
      const stale =
        order.paymentStatus === 'refunding' &&
        (!order.refundClaimedAt || Date.now() - order.refundClaimedAt.getTime() > REFUND_STALE_MS);
      if (order.paymentStatus === 'refunding' && !stale) {
        throw new ConflictException('A refund for this order is already in progress');
      }
      const claimable = ['paid', 'refund_required'].includes(order.paymentStatus) || stale;
      if (!claimable || !order.paymentId) throw new ConflictException('Only paid orders can be refunded');
      await tx
        .update(orders)
        .set({ paymentStatus: 'refunding', refundClaimedAt: new Date() })
        .where(eq(orders.id, orderId));
      return { order, previousStatus: order.paymentStatus };
    });
  }

  /** Undoes `claimRefund` after the provider clearly refused the refund. */
  async releaseRefund(orderId: string, previousStatus: string) {
    await this.db
      .update(orders)
      .set({ paymentStatus: previousStatus as 'paid' })
      .where(and(eq(orders.id, orderId), eq(orders.paymentStatus, 'refunding')));
  }

  /** Step 3: records a refund the provider accepted (order must be claimed) and voids unused codes. */
  async markRefunded(orderId: string) {
    await this.db.transaction(async (tx) => {
      const [order] = await tx
        .update(orders)
        .set({ paymentStatus: 'refunded', refundedAmount: sql`${orders.total}` })
        .where(and(eq(orders.id, orderId), eq(orders.paymentStatus, 'refunding')))
        .returning();
      if (!order)
        throw new ConflictException('Only paid orders can be refunded');
      await tx
        .update(redeemables)
        .set({ status: 'void' })
        .where(
          and(
            eq(redeemables.orderId, orderId),
            eq(redeemables.status, 'valid'),
          ),
        );
    });
    return this.get(orderId);
  }

  /** Atomic: only a 'valid' code can flip to 'redeemed', so double scans lose. */
  async redeem(qrValue: string, input: RedeemInput) {
    const [row] = await this.db
      .update(redeemables)
      .set({
        status: 'redeemed',
        redeemedAt: input.at ?? new Date(),
        redeemedBy: input.staffId,
      })
      .where(
        and(
          eq(redeemables.qrValue, qrValue),
          eq(redeemables.status, 'valid'),
          input.eventId ? eq(redeemables.eventId, input.eventId) : undefined,
        ),
      )
      .returning();
    if (row) {
      this.bus.emit('redeemable.redeemed', row);
      return row;
    }

    const [existing] = await this.db
      .select()
      .from(redeemables)
      .where(eq(redeemables.qrValue, qrValue));
    if (!existing) throw new NotFoundException('Unknown code');
    if (input.eventId && existing.eventId !== input.eventId) {
      throw new ConflictException('This code is for a different event');
    }
    throw new ConflictException(
      `Code is ${existing.status}${existing.redeemedAt ? ` (redeemed ${existing.redeemedAt.toISOString()})` : ''}`,
    );
  }

  /** Everything an offline scanner needs: the public key and each signed code's state. */
  async offlineSet(eventId: string) {
    const rows = await this.db
      .select()
      .from(redeemables)
      .where(eq(redeemables.eventId, eventId));
    return {
      publicKey: publicKeyRaw(),
      eventId,
      generatedAt: new Date().toISOString(),
      items: rows
        .filter((r) => r.qrValue.includes('.'))
        .map((r) => {
          const payload = r.payload as { name?: string; qty?: number };
          return {
            code: r.qrValue,
            kind: r.kind,
            name: payload.name,
            qty: payload.qty,
            status: r.status,
            redeemedAt: r.redeemedAt?.toISOString() ?? null,
          };
        }),
    };
  }

  /**
   * Replays scans made offline, earliest first, so the first scan of a code wins.
   * A code already redeemed (by an online scan or another device) is reported
   * as a conflict for staff to look at, never silently dropped.
   */
  async syncScans(
    eventId: string,
    staffId: string,
    scans: { code: string; scannedAt: Date }[],
  ) {
    const ordered = [...scans].sort(
      (a, b) => a.scannedAt.getTime() - b.scannedAt.getTime(),
    );
    const results: {
      code: string;
      result: 'accepted' | 'already_redeemed' | 'void' | 'unknown';
      firstScannedAt?: string;
    }[] = [];
    for (const scan of ordered) {
      try {
        await this.redeem(scan.code, { staffId, eventId, at: scan.scannedAt });
        results.push({ code: scan.code, result: 'accepted' });
      } catch (e) {
        if (e instanceof NotFoundException) {
          results.push({ code: scan.code, result: 'unknown' });
        } else if (e instanceof ConflictException) {
          const [row] = await this.db
            .select()
            .from(redeemables)
            .where(
              and(
                eq(redeemables.qrValue, scan.code),
                eq(redeemables.eventId, eventId),
              ),
            );
          if (row?.status === 'void')
            results.push({ code: scan.code, result: 'void' });
          else if (row) {
            results.push({
              code: scan.code,
              result: 'already_redeemed',
              firstScannedAt: row.redeemedAt?.toISOString(),
            });
          } else results.push({ code: scan.code, result: 'unknown' });
        } else throw e;
      }
    }
    return results;
  }

  /**
   * Buyer asks to delete their contact details. Allowed once the order is no
   * longer being paid (the contact is needed to take payment), and only once.
   */
  async eraseContact(orderId: string) {
    const [row] = await this.db
      .update(orders)
      .set({ buyerContact: ERASED_CONTACT, contactErasedAt: new Date() })
      .where(
        and(
          eq(orders.id, orderId),
          ne(orders.paymentStatus, 'pending'),
          isNull(orders.contactErasedAt),
        ),
      )
      .returning({ id: orders.id });
    if (row) return this.get(orderId);
    const [existing] = await this.db.select().from(orders).where(eq(orders.id, orderId));
    if (!existing) throw new NotFoundException(`Order ${orderId} not found`);
    if (existing.contactErasedAt) return this.get(orderId);
    throw new ConflictException('Finish or let this order expire before deleting your details');
  }

  /** Erases contact details for orders of events that ended more than RETENTION_DAYS ago. */
  async eraseExpiredContacts(now: Date = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const old = this.db
      .select({ id: events.id })
      .from(events)
      .where(lt(events.dateEnd, cutoff));
    const erased = await this.db
      .update(orders)
      .set({ buyerContact: ERASED_CONTACT, contactErasedAt: now })
      .where(and(isNull(orders.contactErasedAt), inArray(orders.eventId, old)))
      .returning({ id: orders.id });
    if (erased.length > 0) this.log.log(`Erased contact details on ${erased.length} orders past retention`);
    return erased.length;
  }

  /**
   * Claims the refund of one line of a paid order, ahead of paying it back: marks
   * the line refunded, adds its share (price plus its share of the fee) to
   * `refundedAmount`, and voids that line's unused codes. Claiming first means two
   * callers can't refund the same line twice. Returns null when there's nothing
   * to refund. If the provider then fails, call `releaseLineRefund`.
   */
  async claimLineRefund(orderId: string, listingId: string) {
    return this.db.transaction(async (tx) => {
      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .for('update');
      if (!order || order.paymentStatus !== 'paid') return null;
      const items = order.items as OrderItem[];
      const line = items.find((i) => i.listingId === listingId);
      if (!line || line.refunded) return null;

      const lineTotal = line.qty * line.unitPrice;
      const feeShare = order.subtotal > 0 ? Math.round((order.fee * lineTotal) / order.subtotal) : 0;
      // Never hand back more than is left, whatever rounding did.
      const amount = Math.min(lineTotal + feeShare, order.total - order.refundedAmount);
      const refundedAmount = order.refundedAmount + amount;
      await tx
        .update(orders)
        .set({
          items: items.map((i) => (i.listingId === listingId ? { ...i, refunded: true } : i)),
          refundedAmount,
          paymentStatus: refundedAmount >= order.total ? 'refunded' : 'paid',
        })
        .where(eq(orders.id, orderId));
      const voided = await tx
        .update(redeemables)
        .set({ status: 'void' })
        .where(
          and(
            eq(redeemables.orderId, orderId),
            eq(redeemables.status, 'valid'),
            sql`${redeemables.payload}->>'listingId' = ${listingId}`,
          ),
        )
        .returning({ id: redeemables.id });
      return {
        amount,
        paymentId: order.paymentId,
        previousStatus: order.paymentStatus,
        voidedIds: voided.map((v) => v.id),
      };
    });
  }

  /** Undoes `claimLineRefund` when the provider refused the money back. */
  async releaseLineRefund(
    orderId: string,
    listingId: string,
    claim: { amount: number; previousStatus: string; voidedIds: string[] },
  ) {
    await this.db.transaction(async (tx) => {
      const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for('update');
      if (!order) return;
      const items = order.items as OrderItem[];
      await tx
        .update(orders)
        .set({
          items: items.map((i) => (i.listingId === listingId ? { ...i, refunded: false } : i)),
          refundedAmount: order.refundedAmount - claim.amount,
          paymentStatus: claim.previousStatus as 'paid',
        })
        .where(eq(orders.id, orderId));
      if (claim.voidedIds.length > 0) {
        await tx.update(redeemables).set({ status: 'valid' }).where(inArray(redeemables.id, claim.voidedIds));
      }
    });
  }
}
