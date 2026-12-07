import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, getTableColumns, gt, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Principal } from '../../auth/principal.js';
import { DB, type Db } from '../../db/db.module.js';
import { invitation, member, organization, user } from '../../db/auth-schema.js';
import { appUrl, sendMailSafely } from '../../mail/mailer.js';
import { invitationMail } from '../../mail/templates.js';
import { events, listings, orders, organizers, rateLimitBlocks } from '../../db/schema.js';

const INVITE_DAYS = 7;

export const addMemberSchema = z.object({
  email: z.email(),
  role: z.enum(['admin', 'gate', 'booth']),
});

@Injectable()
export class AdminService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** The signed-in user and the organizers they work for. */
  async me(principal: Principal | undefined) {
    if (!principal) return { user: null, organizers: [] };
    const orgIds = principal.memberships.map((m) => m.organizationId);
    const rows = orgIds.length
      ? await this.db.select().from(organizers).where(inArray(organizers.authOrgId, orgIds))
      : [];
    return {
      user: { id: principal.userId, email: principal.email },
      organizers: rows.map((o) => ({
        id: o.id,
        name: o.name,
        role: principal.memberships.find((m) => m.organizationId === o.authOrgId)!.role,
        paymentConnected: Boolean(o.paymentProvider),
      })),
    };
  }

  /** Every event of an organizer, drafts included. */
  listEvents(organizerId: string) {
    return this.db
      .select({
        ...getTableColumns(events),
        // Paid after the stock sold out: the buyer is owed a refund and nothing else will flag it.
        needsRefund: sql<number>`(select count(*)::int from orders o where o.event_id = "events"."id" and o.payment_status = 'refund_required')`,
      })
      .from(events)
      .where(eq(events.organizerId, organizerId))
      .orderBy(desc(events.dateStart));
  }

  /**
   * What the rate limiter and the unpaid-order cap turned away for this event in the
   * last 24 hours. `clients` is how many distinct (hashed) clients were blocked, which
   * separates one client hammering the site from many different people being caught.
   */
  async blockedRequests(eventId: string) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const rows = await this.db
      .select({
        tier: rateLimitBlocks.tier,
        hour: rateLimitBlocks.hour,
        clientHash: rateLimitBlocks.clientHash,
        count: rateLimitBlocks.count,
      })
      .from(rateLimitBlocks)
      .where(and(eq(rateLimitBlocks.eventId, eventId), gt(rateLimitBlocks.hour, since)));

    const byTier = new Map<string, { blocked: number; clients: Set<string> }>();
    const byHour = new Map<string, number>();
    for (const r of rows) {
      const t = byTier.get(r.tier) ?? { blocked: 0, clients: new Set<string>() };
      t.blocked += r.count;
      t.clients.add(r.clientHash);
      byTier.set(r.tier, t);
      const h = r.hour.toISOString();
      byHour.set(h, (byHour.get(h) ?? 0) + r.count);
    }
    const tiers = [...byTier]
      .map(([tier, t]) => ({ tier, blocked: t.blocked, clients: t.clients.size }))
      .sort((a, b) => b.blocked - a.blocked);
    return {
      total: tiers.reduce((n, t) => n + t.blocked, 0),
      tiers,
      hours: [...byHour].map(([hour, blocked]) => ({ hour, blocked })).sort((a, b) => a.hour.localeCompare(b.hour)),
    };
  }

  /**
   * Per-listing sold / redeemed / remaining, plus order and revenue totals.
   * "Sold" counts paid orders only; "redeemed" counts scanned codes.
   */
  async summary(eventId: string) {
    const soldRows = await this.db.execute<{ listing_id: string; sold: string }>(sql`
      select item->>'listingId' as listing_id, sum((item->>'qty')::int) as sold
      from ${orders} o, jsonb_array_elements(o.items) item
      where o.event_id = ${eventId} and o.payment_status = 'paid'
      group by 1`);
    const redeemedRows = await this.db.execute<{ listing_id: string; redeemed: string }>(sql`
      select payload->>'listingId' as listing_id, sum((payload->>'qty')::int) as redeemed
      from redeemables
      where event_id = ${eventId} and status = 'redeemed'
      group by 1`);
    const sold = new Map(soldRows.rows.map((r) => [r.listing_id, Number(r.sold)]));
    const redeemed = new Map(redeemedRows.rows.map((r) => [r.listing_id, Number(r.redeemed)]));

    const items = await this.db.select().from(listings).where(eq(listings.eventId, eventId));
    const byStatus = await this.db
      .select({
        status: orders.paymentStatus,
        count: sql<number>`count(*)::int`,
        total: sql<number>`coalesce(sum(${orders.total}), 0)::int`,
      })
      .from(orders)
      .where(eq(orders.eventId, eventId))
      .groupBy(orders.paymentStatus);

    return {
      listings: items.map((l) => ({
        id: l.id,
        type: l.type,
        name: l.name,
        price: l.price,
        stockQty: l.stockQty,
        sold: sold.get(l.id) ?? 0,
        redeemed: redeemed.get(l.id) ?? 0,
      })),
      orders: Object.fromEntries(byStatus.map((s) => [s.status, { count: s.count, total: s.total }])),
    };
  }

  /** Latest orders for the admin orders view (no QR codes). */
  listOrders(eventId: string, status?: string) {
    return this.db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.eventId, eventId),
          status ? eq(orders.paymentStatus, status as typeof orders.$inferSelect.paymentStatus) : undefined,
        ),
      )
      .orderBy(desc(orders.createdAt))
      .limit(200);
  }

  private async authOrgId(organizerId: string): Promise<string> {
    const [org] = await this.db.select().from(organizers).where(eq(organizers.id, organizerId));
    if (!org?.authOrgId) throw new NotFoundException(`Organizer ${organizerId} not found`);
    return org.authOrgId;
  }

  async listMembers(organizerId: string) {
    const orgId = await this.authOrgId(organizerId);
    return this.db
      .select({
        memberId: member.id,
        userId: user.id,
        email: user.email,
        name: user.name,
        role: member.role,
      })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(eq(member.organizationId, orgId));
  }

  /**
   * Adds someone to the team. An existing account joins straight away. Anyone
   * else gets an emailed invitation that they accept after signing up.
   */
  async addMember(
    organizerId: string,
    input: z.infer<typeof addMemberSchema>,
    inviterId: string,
  ) {
    const orgId = await this.authOrgId(organizerId);
    const email = input.email.toLowerCase();
    const [u] = await this.db.select().from(user).where(eq(user.email, email));
    if (!u) return this.invite(orgId, email, input.role, inviterId);
    const [existing] = await this.db
      .select()
      .from(member)
      .where(and(eq(member.organizationId, orgId), eq(member.userId, u.id)));
    if (existing) throw new ConflictException('They are already on this team');
    const [row] = await this.db
      .insert(member)
      .values({
        id: randomUUID(),
        organizationId: orgId,
        userId: u.id,
        role: input.role,
        createdAt: new Date(),
      })
      .returning();
    return { invited: false, memberId: row.id, userId: u.id, email: u.email, name: u.name, role: row.role };
  }

  private async invite(orgId: string, email: string, role: string, inviterId: string) {
    const [org] = await this.db.select().from(organization).where(eq(organization.id, orgId));
    const expiresAt = new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000);
    // One open invitation per email: inviting again resends it with the new role.
    const [open] = await this.db
      .select()
      .from(invitation)
      .where(
        and(eq(invitation.organizationId, orgId), eq(invitation.email, email), eq(invitation.status, 'pending')),
      );
    const id = open?.id ?? randomUUID();
    if (open) {
      await this.db.update(invitation).set({ role, expiresAt }).where(eq(invitation.id, id));
    } else {
      await this.db.insert(invitation).values({ id, organizationId: orgId, email, role, expiresAt, inviterId });
    }
    sendMailSafely(invitationMail(email, org.name, `${appUrl()}/accept-invitation/${id}`));
    return { invited: true, invitationId: id, email, role };
  }

  async listInvitations(organizerId: string) {
    const orgId = await this.authOrgId(organizerId);
    return this.db
      .select({ id: invitation.id, email: invitation.email, role: invitation.role, expiresAt: invitation.expiresAt })
      .from(invitation)
      .where(
        and(
          eq(invitation.organizationId, orgId),
          eq(invitation.status, 'pending'),
          gt(invitation.expiresAt, new Date()),
        ),
      );
  }

  async revokeInvitation(organizerId: string, invitationId: string) {
    const orgId = await this.authOrgId(organizerId);
    const [row] = await this.db
      .update(invitation)
      .set({ status: 'canceled' })
      .where(
        and(eq(invitation.id, invitationId), eq(invitation.organizationId, orgId), eq(invitation.status, 'pending')),
      )
      .returning({ id: invitation.id });
    if (!row) throw new NotFoundException('Invitation not found');
    return { revoked: true };
  }

  async removeMember(organizerId: string, memberId: string) {
    const orgId = await this.authOrgId(organizerId);
    const [m] = await this.db
      .select()
      .from(member)
      .where(and(eq(member.id, memberId), eq(member.organizationId, orgId)));
    if (!m) throw new NotFoundException('Team member not found');
    if (m.role === 'owner') throw new ConflictException('The owner cannot be removed');
    await this.db.delete(member).where(eq(member.id, memberId));
    return { removed: true };
  }
}
