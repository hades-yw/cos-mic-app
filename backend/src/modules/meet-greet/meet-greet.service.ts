import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, eq, gt, isNull, lt } from 'drizzle-orm';
import { z } from 'zod';
import { DB, type Db } from '../../db/db.module.js';
import { eventModules, listings, participations, profiles } from '../../db/schema.js';
import { ListingsApi } from '../../platform/listings/listings.service.js';
import { MEET_GREET_KEY } from './meet-greet.manifest.js';
import { meetGreetSlots } from './schema.js';

export const createSlotSchema = z
  .object({
    participationId: z.uuid(),
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
    /** How many people can book this slot. */
    capacity: z.number().int().min(1).max(1000),
    /** Minor units; 0 is a free slot. */
    price: z.number().int().min(0),
  })
  .refine((s) => s.endsAt > s.startsAt, { message: 'The slot must end after it starts', path: ['endsAt'] });

export const copyDaySchema = z
  .object({
    /** YYYY-MM-DD in the event's time zone. */
    fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .refine((d) => d.fromDate !== d.toDate, { message: 'Pick a different day to copy to', path: ['toDate'] });

const TZ = 'Asia/Kuala_Lumpur'; // UTC+8, shared by Malaysia, Singapore and China

/** "Sat 12 Dec, 2:00–2:15 pm" */
function describeTime(start: Date, end: Date): string {
  const day = new Intl.DateTimeFormat('en-MY', { weekday: 'short', day: 'numeric', month: 'short', timeZone: TZ }).format(start);
  const t = (d: Date) =>
    new Intl.DateTimeFormat('en-MY', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: TZ })
      .format(d)
      .replace(/\s?(am|pm)$/i, '');
  const suffix = new Intl.DateTimeFormat('en-MY', { hour: 'numeric', hour12: true, timeZone: TZ })
    .format(end)
    .match(/(am|pm)/i)?.[1];
  return `${day}, ${t(start)}–${t(end)} ${suffix ?? ''}`.trim();
}

@Injectable()
export class MeetGreetService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly listingsApi: ListingsApi,
  ) {}

  private async assertEnabled(eventId: string) {
    const [row] = await this.db
      .select()
      .from(eventModules)
      .where(and(eq(eventModules.eventId, eventId), eq(eventModules.moduleKey, MEET_GREET_KEY)));
    if (!row?.enabled) throw new ConflictException("Meet & greet isn't turned on for this event");
  }

  async create(eventId: string, input: z.infer<typeof createSlotSchema>) {
    await this.assertEnabled(eventId);
    const [who] = await this.db
      .select({ part: participations, name: profiles.displayName })
      .from(participations)
      .innerJoin(profiles, eq(profiles.id, participations.profileId))
      .where(and(eq(participations.id, input.participationId), eq(participations.eventId, eventId)));
    if (!who) throw new NotFoundException('Participant not found in this event');
    if (who.part.role !== 'cosplayer') {
      throw new BadRequestException('Meet & greet slots are for cosplayers');
    }

    return this.db.transaction(async (tx) => {
      // One cosplayer can't be in two slots at once (cancelled slots don't count).
      const clash = await tx
        .select({ id: meetGreetSlots.id })
        .from(meetGreetSlots)
        .where(
          and(
            eq(meetGreetSlots.participationId, input.participationId),
            isNull(meetGreetSlots.cancelledAt),
            lt(meetGreetSlots.startsAt, input.endsAt),
            gt(meetGreetSlots.endsAt, input.startsAt),
          ),
        );
      if (clash.length > 0) {
        throw new ConflictException(`${who.name} already has a slot that overlaps this time`);
      }
      const listing = await this.listingsApi.create(
        {
          eventId,
          participationId: input.participationId,
          type: 'meet_greet',
          name: `Meet ${who.name} · ${describeTime(input.startsAt, input.endsAt)}`,
          price: input.price,
          stockQty: input.capacity,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
        },
        tx,
      );
      const [slot] = await tx
        .insert(meetGreetSlots)
        .values({
          eventId,
          participationId: input.participationId,
          listingId: listing.id,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          capacity: input.capacity,
        })
        .returning();
      return { ...slot, listingName: listing.name };
    });
  }

  /**
   * Repeats one day's slots on another day: same cosplayers, times, capacity and
   * price. Cancelled slots are left out, and a slot that would clash with one the
   * cosplayer already has that day is skipped rather than failing the lot.
   */
  async copyDay(eventId: string, input: z.infer<typeof copyDaySchema>) {
    const dayOf = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
    const shiftDays = Math.round(
      (Date.parse(`${input.toDate}T00:00:00+08:00`) - Date.parse(`${input.fromDate}T00:00:00+08:00`)) / 86_400_000,
    );
    const source = (await this.list(eventId)).filter((s) => dayOf(s.startsAt) === input.fromDate);
    if (source.length === 0) throw new NotFoundException(`No slots on ${input.fromDate}`);

    let created = 0;
    const skipped: string[] = [];
    for (const s of source) {
      try {
        await this.create(eventId, {
          participationId: s.participationId,
          startsAt: new Date(s.startsAt.getTime() + shiftDays * 86_400_000),
          endsAt: new Date(s.endsAt.getTime() + shiftDays * 86_400_000),
          capacity: s.capacity,
          price: s.price,
        });
        created++;
      } catch (e) {
        if (!(e instanceof ConflictException)) throw e;
        skipped.push(`${s.cosplayer} ${describeTime(s.startsAt, s.endsAt)}`);
      }
    }
    return { created, skipped };
  }

  /** Public list, soonest first. `remaining` is the listing's live stock. */
  async list(eventId: string, includeCancelled = false) {
    const rows = await this.db
      .select({
        slot: meetGreetSlots,
        name: profiles.displayName,
        booth: participations.boothLocation,
        price: listings.price,
        remaining: listings.stockQty,
      })
      .from(meetGreetSlots)
      .innerJoin(listings, eq(listings.id, meetGreetSlots.listingId))
      .innerJoin(participations, eq(participations.id, meetGreetSlots.participationId))
      .innerJoin(profiles, eq(profiles.id, participations.profileId))
      .where(
        and(
          eq(meetGreetSlots.eventId, eventId),
          includeCancelled ? undefined : isNull(meetGreetSlots.cancelledAt),
        ),
      )
      .orderBy(asc(meetGreetSlots.startsAt));
    return rows.map((r) => ({
      id: r.slot.id,
      listingId: r.slot.listingId,
      participationId: r.slot.participationId,
      cosplayer: r.name,
      booth: r.booth,
      startsAt: r.slot.startsAt,
      endsAt: r.slot.endsAt,
      capacity: r.slot.capacity,
      remaining: r.remaining,
      price: r.price,
      cancelled: Boolean(r.slot.cancelledAt),
    }));
  }

  /**
   * Cancels a slot: nobody can book it any more. Existing paid bookings are not
   * refunded automatically; the count is returned so the organizer can refund them.
   */
  async cancel(eventId: string, slotId: string) {
    return this.db.transaction(async (tx) => {
      const [slot] = await tx
        .update(meetGreetSlots)
        .set({ cancelledAt: new Date() })
        .where(
          and(
            eq(meetGreetSlots.id, slotId),
            eq(meetGreetSlots.eventId, eventId),
            isNull(meetGreetSlots.cancelledAt),
          ),
        )
        .returning();
      if (!slot) throw new NotFoundException('Slot not found, or already cancelled');
      // Withdraw the listing so nothing can book it, including stock freed by
      // expiring unpaid orders.
      const listing = await this.listingsApi.deactivate(slot.listingId, tx);
      // Places held or paid are gone from stock, so capacity minus stock is the
      // number of bookings the organizer may need to refund.
      return { slotId, listing: listing.name, booked: slot.capacity - listing.stockQty };
    });
  }
}
