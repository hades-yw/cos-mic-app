import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OrdersService } from '../core/orders/orders.service.js';
import { db, pool } from '../db/client.js';
import { events, orders, organizers } from '../db/schema.js';
import { encryptCredentials } from './credentials.js';
import { PaymentsService } from './payments.service.js';

/** Runs against the local Postgres (docker compose up -d); skipped when it is not reachable. */
const dbUp = await pool
  .query('select 1')
  .then(() => true)
  .catch(() => false);

describe.skipIf(!dbUp)('whole-order refund claim', () => {
  let server: Server;
  let refundCalls = 0;
  let refundStatus = 200;
  let orgId: string;
  let eventId: string;
  let payments: PaymentsService;

  beforeAll(async () => {
    process.env.PAYMENT_CREDENTIALS_KEY ??= randomBytes(32).toString('base64');
    server = createServer((req, res) => {
      if (req.url === '/v1/refund') refundCalls++;
      // Slow enough that simultaneous callers overlap.
      setTimeout(() => {
        res.statusCode = refundStatus;
        res.end('{}');
      }, 150);
    });
    await new Promise<void>((r) => server.listen(0, r));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const [org] = await db
      .insert(organizers)
      .values({
        name: 'refund-claim-test',
        paymentProvider: 'hitpay',
        paymentCredentials: encryptCredentials({ apiKey: 'k', salt: 's', baseUrl }),
      })
      .returning();
    orgId = org.id;
    const [ev] = await db
      .insert(events)
      .values({
        organizerId: orgId,
        name: 'refund-claim-test',
        dateStart: new Date(Date.now() + 864e5),
        dateEnd: new Date(Date.now() + 2 * 864e5),
        currency: 'MYR',
      })
      .returning();
    eventId = ev.id;
    payments = new PaymentsService(db, new OrdersService(db, {} as never, {} as never));
  });

  afterAll(async () => {
    if (eventId) {
      await db.delete(orders).where(eq(orders.eventId, eventId));
      await db.delete(events).where(eq(events.id, eventId));
    }
    if (orgId) await db.delete(organizers).where(eq(organizers.id, orgId));
    server?.close();
    await pool.end();
  });

  async function paidOrder() {
    const [o] = await db
      .insert(orders)
      .values({
        eventId,
        buyerContact: 'a@b.co',
        items: [],
        subtotal: 1000,
        total: 1000,
        paymentStatus: 'paid',
        paymentId: `pay_${randomBytes(4).toString('hex')}`,
      })
      .returning();
    return o.id;
  }
  const status = async (id: string) =>
    (await db.select().from(orders).where(eq(orders.id, id)))[0].paymentStatus;

  it('reaches the provider once when several refunds fire at once', async () => {
    const id = await paidOrder();
    refundCalls = 0;
    refundStatus = 200;
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => payments.refund(id)));
    expect(refundCalls).toBe(1);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await status(id)).toBe('refunded');
  });

  it('puts the order back when the provider clearly refuses', async () => {
    const id = await paidOrder();
    refundCalls = 0;
    refundStatus = 400;
    await expect(payments.refund(id)).rejects.toThrow();
    expect(await status(id)).toBe('paid');
    refundStatus = 200;
    await payments.refund(id);
    expect(await status(id)).toBe('refunded');
    expect(refundCalls).toBe(2);
  });

  it('leaves the order in refunding when the outcome is unknown, and blocks a quick retry', async () => {
    const id = await paidOrder();
    refundCalls = 0;
    refundStatus = 502;
    await expect(payments.refund(id)).rejects.toThrow();
    expect(await status(id)).toBe('refunding');
    refundStatus = 200;
    await expect(payments.refund(id)).rejects.toThrow(/already in progress/);
    expect(refundCalls).toBe(1);
    // After the claim goes stale an operator can retry it.
    await db.update(orders).set({ refundClaimedAt: new Date(Date.now() - 11 * 60_000) }).where(eq(orders.id, id));
    await payments.refund(id);
    expect(await status(id)).toBe('refunded');
  });
});
