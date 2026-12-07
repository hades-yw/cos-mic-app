import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { OrdersService, type OrderItem } from '../core/orders/orders.service.js';
import { DB, type Db } from '../db/db.module.js';
import { events, listings, orders, organizers } from '../db/schema.js';
import { decryptCredentials, encryptCredentials } from './credentials.js';
import { HitPayProvider, type HitPayCredentials } from './hitpay.provider.js';
import { type CurrencyCode, type PaymentProvider, RefundRejected } from './payment-provider.js';

export const connectPaymentSchema = z.object({
  provider: z.literal('hitpay'),
  apiKey: z.string().min(1),
  salt: z.string().min(1),
  sandbox: z.boolean().default(false),
});

export const checkoutSchema = z.object({ returnUrl: z.url() });

const allowedOrigins = () =>
  (process.env.TRUSTED_ORIGINS ?? 'http://localhost:3001').split(',').map((o) => o.trim());

@Injectable()
export class PaymentsService {
  private readonly log = new Logger(PaymentsService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly orders: OrdersService,
  ) {}

  /** Stores an organizer's own merchant credentials, encrypted. Never returned. */
  async connect(organizerId: string, input: z.infer<typeof connectPaymentSchema>) {
    const { provider, ...creds } = input;
    const [row] = await this.db
      .update(organizers)
      .set({ paymentProvider: provider, paymentCredentials: encryptCredentials(creds) })
      .where(eq(organizers.id, organizerId))
      .returning();
    if (!row) throw new NotFoundException(`Organizer ${organizerId} not found`);
    const base = process.env.BETTER_AUTH_URL ?? 'http://localhost:3000';
    return {
      provider,
      sandbox: input.sandbox,
      /** Register this URL in the HitPay dashboard for payment_request.completed. */
      webhookUrl: `${base}/webhooks/payments/${provider}/${organizerId}`,
    };
  }

  private async providerFor(organizerId: string): Promise<PaymentProvider> {
    const [org] = await this.db
      .select()
      .from(organizers)
      .where(eq(organizers.id, organizerId));
    if (!org) throw new NotFoundException(`Organizer ${organizerId} not found`);
    if (org.paymentProvider !== 'hitpay' || !org.paymentCredentials) {
      throw new ConflictException('Organizer has not connected a payment provider');
    }
    return new HitPayProvider(decryptCredentials<HitPayCredentials>(org.paymentCredentials));
  }

  /** Starts the provider checkout for a pending order. */
  async checkout(orderId: string, input: z.infer<typeof checkoutSchema>) {
    if (!allowedOrigins().includes(new URL(input.returnUrl).origin)) {
      throw new BadRequestException('returnUrl origin is not allowed');
    }
    const [row] = await this.db
      .select({ order: orders, event: events })
      .from(orders)
      .innerJoin(events, eq(events.id, orders.eventId))
      .where(eq(orders.id, orderId));
    if (!row) throw new NotFoundException(`Order ${orderId} not found`);
    const { order, event } = row;
    if (order.paymentStatus !== 'pending' || order.expiresAt < new Date()) {
      throw new ConflictException('Order is no longer payable');
    }

    const provider = await this.providerFor(event.organizerId);
    const session = await provider.createPayment({
      orderId,
      amount: order.total,
      currency: event.currency as CurrencyCode,
      buyerContact: order.buyerContact,
      returnUrl: input.returnUrl,
    });
    await this.db
      .update(orders)
      .set({ paymentProviderRef: session.providerRef })
      .where(eq(orders.id, orderId));
    return { checkoutUrl: session.checkoutUrl };
  }

  /**
   * Public webhook. The organizer id in the URL selects whose signing salt to
   * use; after the signature checks out, the order must belong to that same
   * organizer and match the amount we asked for.
   */
  async handleWebhook(
    organizerId: string,
    headers: Record<string, string | string[] | undefined>,
    rawBody: Buffer,
  ) {
    const provider = await this.providerFor(organizerId);
    let result;
    try {
      result = provider.parseWebhook(headers, rawBody);
    } catch {
      throw new UnauthorizedException('Invalid webhook');
    }
    if (result.status !== 'completed') return { received: true };

    const [row] = await this.db
      .select({ order: orders, event: events })
      .from(orders)
      .innerJoin(events, eq(events.id, orders.eventId))
      .where(eq(orders.id, result.orderId));
    if (!row || row.event.organizerId !== organizerId) {
      this.log.warn(`Webhook for unknown order ${result.orderId} (organizer ${organizerId})`);
      return { received: true };
    }
    const { order, event } = row;
    if (
      order.paymentProviderRef !== result.providerRef ||
      order.total !== result.amount ||
      event.currency !== result.currency
    ) {
      this.log.error(`Webhook mismatch for order ${order.id}; ignoring`);
      return { received: true };
    }
    await this.orders.markPaid(order.id, result.paymentId);
    return { received: true };
  }

  /**
   * Whole-order refund, claim first: the order flips to `refunding` in one locked
   * step, so concurrent refunds (double click, buyer plus organizer, a retry, a
   * cancel-event run twice) reach the provider once. Then the provider is called,
   * then the order is marked refunded and unused codes voided. If the provider
   * clearly refuses, the order goes back to its old status. If the answer is
   * unknown (timeout, 5xx) it stays `refunding` so a person checks the provider.
   */
  async refund(orderId: string) {
    const [row] = await this.db
      .select({ order: orders, event: events })
      .from(orders)
      .innerJoin(events, eq(events.id, orders.eventId))
      .where(eq(orders.id, orderId));
    if (!row) throw new NotFoundException(`Order ${orderId} not found`);
    // Look up the provider before claiming, so a missing connection never strands an order.
    const provider = await this.providerFor(row.event.organizerId);
    const { order, previousStatus } = await this.orders.claimRefund(orderId);
    try {
      // Anything already returned for a cancelled line is not paid back twice.
      await provider.refund(order.paymentId!, order.total - order.refundedAmount, row.event.currency as CurrencyCode);
    } catch (e) {
      if (e instanceof RefundRejected) await this.orders.releaseRefund(orderId, previousStatus);
      else this.log.error(`Refund outcome unknown for order ${orderId}; left in "refunding"`, e);
      throw e;
    }
    return this.orders.markRefunded(orderId);
  }

  /** Self-service refund. Follows the event's refund policy; the order id is the buyer's proof. */
  async refundByBuyer(orderId: string) {
    const order = await this.orders.get(orderId);
    if (!order.refund.allowed) {
      throw new ConflictException(REFUND_BLOCK_MESSAGE[order.refund.reason ?? 'not_paid']);
    }
    return this.refund(orderId);
  }

  /**
   * Cancels an event and refunds every paid order. Safe to run again: orders
   * already refunded are skipped, so any that failed can be retried.
   */
  async cancelEvent(eventId: string) {
    const [event] = await this.db.select().from(events).where(eq(events.id, eventId));
    if (!event) throw new NotFoundException(`Event ${eventId} not found`);
    if (event.status === 'closed') throw new ConflictException('Event is already closed');
    await this.db.update(events).set({ status: 'cancelled' }).where(eq(events.id, eventId));
    const due = await this.db
      .select({ id: orders.id })
      .from(orders)
      .where(and(eq(orders.eventId, eventId), inArray(orders.paymentStatus, ['paid', 'refund_required'])));
    return this.refundAll(due.map((o) => o.id));
  }

  /**
   * Refunds everyone who booked a withdrawn listing (e.g. a cancelled meet &
   * greet slot). An order holding only that listing is refunded whole. In a
   * mixed order only that line is returned (with its share of any fee) and its
   * codes voided; the rest of the order stands.
   */
  async refundListingOrders(listingId: string) {
    const [listing] = await this.db.select().from(listings).where(eq(listings.id, listingId));
    if (!listing) throw new NotFoundException(`Listing ${listingId} not found`);
    const paid = await this.db
      .select()
      .from(orders)
      .where(and(eq(orders.eventId, listing.eventId), eq(orders.paymentStatus, 'paid')));
    const mine = paid.filter((o) =>
      (o.items as OrderItem[]).some((i) => i.listingId === listingId && !i.refunded),
    );
    let refunded = 0;
    let partial = 0;
    const failed: string[] = [];
    for (const o of mine) {
      const only = (o.items as OrderItem[]).every((i) => i.listingId === listingId || i.refunded);
      try {
        if (only) {
          await this.refund(o.id);
          refunded++;
        } else if (await this.refundLine(o.id, listingId, listing.eventId)) {
          partial++;
        }
      } catch {
        failed.push(o.id);
      }
    }
    return { refunded, partial, failed };
  }

  /** Returns one line's money, putting it back if the provider refuses. */
  private async refundLine(orderId: string, listingId: string, eventId: string): Promise<boolean> {
    const claim = await this.orders.claimLineRefund(orderId, listingId);
    if (!claim) return false;
    try {
      // A free line has nothing to send back.
      if (claim.amount > 0) {
        const [event] = await this.db.select().from(events).where(eq(events.id, eventId));
        if (!claim.paymentId) throw new ConflictException('Order has no payment to refund');
        const provider = await this.providerFor(event.organizerId);
        await provider.refund(claim.paymentId, claim.amount, event.currency as CurrencyCode);
      }
    } catch (e) {
      await this.orders.releaseLineRefund(orderId, listingId, claim);
      throw e;
    }
    return true;
  }

  private async refundAll(ids: string[]) {
    let refunded = 0;
    const failed: string[] = [];
    // One at a time: provider rate limits matter more than speed here.
    for (const id of ids) {
      try {
        await this.refund(id);
        refunded++;
      } catch {
        failed.push(id);
      }
    }
    return { refunded, failed };
  }
}

const REFUND_BLOCK_MESSAGE = {
  not_paid: 'Only paid orders can be refunded',
  non_refundable: 'This event does not offer refunds',
  past_cutoff: 'The refund period for this event has ended',
  already_used: 'Part of this order has already been used',
} as const;
