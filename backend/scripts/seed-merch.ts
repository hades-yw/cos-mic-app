/**
 * Local demo data for the standalone merch shop (`events.kind = 'store'`, shown at /merch):
 * one shop, a handful of products, and paid buyer orders with pickup codes.
 * Safe to re-run: does nothing if the demo shop already exists.
 *
 *   node --env-file .env --import tsx scripts/seed-merch.ts
 */
import { and, eq, inArray } from 'drizzle-orm';
import { db, pool } from '../src/db/client.js';
import { events, listings, orders, organizers, redeemables } from '../src/db/schema.js';
import { user } from '../src/db/auth-schema.js';
import { signedCode } from '../src/platform/redeemables/signing.js';

const SHOP_NAME = 'Cos-Mic Shop';

/** Minor units (sen). `start` is the opening stock; sales below reduce what is left. */
const PRODUCTS = [
  { key: 'tote', photo: '/merch/tote.jpg', name: 'Cos-Mic Canvas Tote', price: 3500, start: 60, description: 'Heavy canvas tote with the Cos-Mic logo. Fits a wig box and a few prints.' },
  { key: 'pins', photo: '/merch/pins.jpg', name: 'Enamel Pin Set (4 pcs)', price: 3200, start: 80, description: 'Four hard-enamel pins: mascot, star, ribbon and logo.' },
  { key: 'standee', photo: '/merch/standee.jpg', name: 'Acrylic Standee', price: 1800, start: 40, description: '12 cm double-sided standee of the festival mascot.' },
  { key: 'print', photo: '/merch/print.jpg', name: 'A4 Art Print', price: 2200, start: 50, description: 'Limited A4 print on matte 250gsm paper.' },
  { key: 'stickers', photo: '/merch/stickers.jpg', name: 'Sticker Sheet Bundle', price: 1200, start: 100, description: 'Three waterproof sticker sheets.' },
  { key: 'lanyard', photo: '/merch/lanyard.jpg', name: 'Festival Lanyard', price: 1500, start: 70, description: 'Woven lanyard with a detachable badge clip.' },
] as const;
type Key = (typeof PRODUCTS)[number]['key'];

interface Sale {
  email: string;
  lines: [Key, number][];
  method: string;
  status: 'paid' | 'refunded' | 'expired';
  /** Pickup code already scanned at the counter. */
  collected?: boolean;
  daysAgo: number;
}

const SALES: Sale[] = [
  { email: 'mei@cosmic.test', lines: [['tote', 1], ['stickers', 2]], method: 'card', status: 'paid', collected: true, daysAgo: 9 },
  { email: 'arjun@cosmic.test', lines: [['pins', 1]], method: 'fpx', status: 'paid', daysAgo: 7 },
  { email: 'lina@cosmic.test', lines: [['print', 2], ['standee', 1]], method: 'alipay', status: 'paid', collected: true, daysAgo: 6 },
  { email: 'kai@cosmic.test', lines: [['lanyard', 1], ['pins', 2]], method: 'wechat', status: 'paid', daysAgo: 4 },
  { email: 'sora@cosmic.test', lines: [['standee', 2]], method: 'card', status: 'refunded', daysAgo: 3 },
  { email: 'hui@cosmic.test', lines: [['tote', 2], ['print', 1], ['stickers', 1]], method: 'card', status: 'paid', daysAgo: 2 },
  { email: 'mei@cosmic.test', lines: [['lanyard', 2]], method: 'card', status: 'paid', daysAgo: 1 },
  { email: 'arjun@cosmic.test', lines: [['tote', 1]], method: 'fpx', status: 'expired', daysAgo: 1 },
];

async function main() {
  const [existing] = await db
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.kind, 'store'), eq(events.name, SHOP_NAME)));
  if (existing) {
    console.log(`"${SHOP_NAME}" already exists (${existing.id}); nothing to do.`);
    return;
  }

  const [organizer] = await db.select().from(organizers).where(eq(organizers.name, 'Demo Organizer'));
  if (!organizer) throw new Error('No "Demo Organizer" found; create an organizer first.');

  const emails = [...new Set(SALES.map((s) => s.email))];
  const users = await db.select({ id: user.id, email: user.email }).from(user).where(inArray(user.email, emails));
  const userId = new Map(users.map((u) => [u.email, u.id]));
  const missing = emails.filter((e) => !userId.has(e));
  if (missing.length) throw new Error(`Missing accounts: ${missing.join(', ')}`);

  // Stock held by sales that still count (expired orders released theirs; refunded ones got it back).
  const held = new Map<Key, number>();
  for (const s of SALES.filter((s) => s.status === 'paid')) {
    for (const [k, q] of s.lines) held.set(k, (held.get(k) ?? 0) + q);
  }

  await db.transaction(async (tx) => {
    const now = new Date();
    const [store] = await tx
      .insert(events)
      .values({
        organizerId: organizer.id,
        name: SHOP_NAME,
        kind: 'store',
        dateStart: now,
        dateEnd: new Date(now.getTime() + 10 * 365 * 24 * 3600 * 1000),
        currency: 'MYR',
        status: 'published',
        refundable: true,
      })
      .returning();

    const rows = await tx
      .insert(listings)
      .values(
        PRODUCTS.map((p) => ({
          eventId: store.id,
          type: 'merch' as const,
          name: p.name,
          description: p.description,
          photo: p.photo,
          price: p.price,
          stockQty: p.start - (held.get(p.key) ?? 0),
        })),
      )
      .returning();
    const listing = new Map(PRODUCTS.map((p, i) => [p.key, rows[i]]));

    for (const s of SALES) {
      const items = s.lines.map(([k, qty]) => {
        const l = listing.get(k)!;
        return { listingId: l.id, name: l.name, type: 'merch' as const, qty, unitPrice: l.price, photo: l.photo };
      });
      const total = items.reduce((sum, i) => sum + i.qty * i.unitPrice, 0);
      const created = new Date(now.getTime() - s.daysAgo * 24 * 3600 * 1000);
      const [order] = await tx
        .insert(orders)
        .values({
          eventId: store.id,
          userId: userId.get(s.email)!,
          buyerContact: s.email,
          items,
          subtotal: total,
          total,
          paymentMethod: s.method,
          paymentId: s.status === 'expired' ? null : 'dev',
          paymentStatus: s.status,
          refundedAmount: s.status === 'refunded' ? total : 0,
          expiresAt: new Date(created.getTime() + 15 * 60 * 1000),
          createdAt: created,
        })
        .returning();

      if (s.status === 'expired') continue;
      // Merch gets one pickup code per line, as in OrdersService.
      await tx.insert(redeemables).values(
        items.map((item) => ({
          eventId: store.id,
          orderId: order.id,
          kind: 'merch_pickup',
          payload: { listingId: item.listingId, name: item.name, qty: item.qty, photo: item.photo },
          qrValue: signedCode(store.id, 'merch_pickup'),
          status: s.status === 'refunded' ? ('void' as const) : s.collected ? ('redeemed' as const) : ('valid' as const),
          redeemedAt: s.collected ? created : null,
          redeemedBy: s.collected ? 'seed' : null,
          createdAt: created,
        })),
      );
    }
    console.log(`Created "${SHOP_NAME}" (${store.id}): ${rows.length} products, ${SALES.length} orders.`);
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
