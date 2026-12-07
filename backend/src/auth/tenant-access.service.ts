import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DB, type Db } from '../db/db.module.js';
import {
  events,
  listings,
  organizers,
  participations,
  redeemables,
} from '../db/schema.js';
import { ROLES_FOR } from './auth.guard.js';
import type { Principal } from './principal.js';

type Level = 'admin' | 'staff';

/**
 * Organizer scoping. The guard only proves someone is staff somewhere; these
 * checks prove they are staff of the organizer that owns the resource.
 */
@Injectable()
export class TenantAccess {
  constructor(@Inject(DB) private readonly db: Db) {}

  async assertOrganizer(
    principal: Principal | undefined,
    organizerId: string,
    level: Level,
  ) {
    const [org] = await this.db
      .select()
      .from(organizers)
      .where(eq(organizers.id, organizerId));
    if (!org) throw new NotFoundException(`Organizer ${organizerId} not found`);
    const allowed = ROLES_FOR[level];
    const ok = principal?.memberships.some(
      (m) => m.organizationId === org.authOrgId && allowed.includes(m.role),
    );
    if (!ok) throw new ForbiddenException();
  }

  async assertEvent(principal: Principal | undefined, eventId: string, level: Level) {
    const [event] = await this.db.select().from(events).where(eq(events.id, eventId));
    if (!event) throw new NotFoundException(`Event ${eventId} not found`);
    await this.assertOrganizer(principal, event.organizerId, level);
  }

  async assertParticipation(
    principal: Principal | undefined,
    participationId: string,
    level: Level,
  ) {
    const [p] = await this.db
      .select()
      .from(participations)
      .where(eq(participations.id, participationId));
    if (!p) throw new NotFoundException(`Participation ${participationId} not found`);
    await this.assertEvent(principal, p.eventId, level);
  }

  async assertListing(principal: Principal | undefined, listingId: string, level: Level) {
    const [l] = await this.db.select().from(listings).where(eq(listings.id, listingId));
    if (!l) throw new NotFoundException(`Listing ${listingId} not found`);
    await this.assertEvent(principal, l.eventId, level);
  }

  /** A scanner may only redeem codes issued for its own organizer's events. */
  async assertRedeemable(principal: Principal | undefined, qrValue: string, level: Level) {
    const [r] = await this.db
      .select()
      .from(redeemables)
      .where(eq(redeemables.qrValue, qrValue));
    if (!r) throw new NotFoundException('Unknown code');
    await this.assertEvent(principal, r.eventId, level);
  }
}
