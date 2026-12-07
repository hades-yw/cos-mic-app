import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, eq, gte, inArray, isNull, lt, ne, sql } from 'drizzle-orm';
import { z, ZodError } from 'zod';
import { DB, type Db } from '../../db/db.module.js';
import { eventModules, events, listings, orders, participations } from '../../db/schema.js';
import { feePolicySchema } from '../../payments/fee-policy.js';
import { CROWD_LEVELS } from '../../rate-limit/tiers.js';
import { ModuleRegistry } from '../../platform/modules/module-registry.service.js';

/** The event fields themselves, with no defaults, so an update can leave any of them out. */
const eventFields = z.object({
  organizerId: z.uuid(),
  name: z.string().min(1),
  kind: z.enum(['event', 'store']),
  dateStart: z.coerce.date(),
  dateEnd: z.coerce.date(),
  venue: z.string().optional(),
  currency: z.enum(['MYR', 'SGD', 'CNY']),
  feePolicy: feePolicySchema,
  refundable: z.boolean(),
  refundCutoff: z.coerce.date().optional(),
  crowdLevel: z.enum(CROWD_LEVELS),
  maxOpenOrders: z.number().int().min(1).max(50),
});

export const createEventSchema = eventFields.extend({
  kind: z.enum(['event', 'store']).default('event'),
  feePolicy: feePolicySchema.default(feePolicySchema.parse({})),
  refundable: z.boolean().default(false),
  crowdLevel: z.enum(CROWD_LEVELS).default('normal'),
  maxOpenOrders: z.number().int().min(1).max(50).default(3),
});

// Built from the default-free fields: `.partial()` on the create schema would quietly
// re-apply every default, so changing one field would reset refunds, fees and limits.
export const updateEventSchema = eventFields
  .omit({ organizerId: true, currency: true, kind: true })
  .partial()
  .extend({
    status: z.enum(['draft', 'published', 'live', 'closed']).optional(),
    refundCutoff: z.coerce.date().nullable().optional(),
  });

export const duplicateEventSchema = z
  .object({
    name: z.string().min(1).optional(),
    dateStart: z.coerce.date(),
    dateEnd: z.coerce.date(),
    venue: z.string().optional(),
    include: z
      .object({
        participants: z.boolean().default(true),
        listings: z.boolean().default(true),
        modules: z.boolean().default(true),
      })
      .default({ participants: true, listings: true, modules: true }),
  })
  .refine((e) => e.dateEnd >= e.dateStart, { message: 'The event must end on or after its start', path: ['dateEnd'] });

export const setModuleSchema = z.object({
  enabled: z.boolean().default(true),
  config: z.unknown().default({}),
});

@Injectable()
export class EventsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly registry: ModuleRegistry,
  ) {}

  async create(input: z.infer<typeof createEventSchema>) {
    const [event] = await this.db.insert(events).values(input).returning();
    return event;
  }

  /** Public listing: drafts are never shown. */
  list(filter?: 'upcoming' | 'past') {
    const now = new Date();
    const notDraft = and(ne(events.status, 'draft'), eq(events.kind, 'event'));
    const where =
      filter === 'upcoming'
        ? and(notDraft, gte(events.dateEnd, now))
        : filter === 'past'
          ? and(notDraft, lt(events.dateEnd, now))
          : notDraft;
    return this.db.select().from(events).where(where).orderBy(events.dateStart);
  }

  /** Open standing shops with what they sell, for the Merchandise tab. */
  async stores() {
    const open = await this.db
      .select()
      .from(events)
      .where(and(eq(events.kind, 'store'), inArray(events.status, ['published', 'live'])))
      .orderBy(events.name);
    if (open.length === 0) return [];
    const items = await this.db
      .select()
      .from(listings)
      .where(
        and(
          inArray(listings.eventId, open.map((s) => s.id)),
          eq(listings.type, 'merch'),
          eq(listings.active, true),
        ),
      );
    return open.map((store) => ({ store, listings: items.filter((l) => l.eventId === store.id) }));
  }

  async update(id: string, input: z.infer<typeof updateEventSchema>) {
    const [row] = await this.db
      .update(events)
      .set(input)
      .where(eq(events.id, id))
      .returning();
    if (!row) throw new NotFoundException(`Event ${id} not found`);
    return row;
  }

  async get(id: string) {
    const [event] = await this.db.select().from(events).where(eq(events.id, id));
    if (!event) throw new NotFoundException(`Event ${id} not found`);
    return event;
  }

  async listModules(eventId: string) {
    await this.get(eventId);
    return this.db
      .select()
      .from(eventModules)
      .where(eq(eventModules.eventId, eventId));
  }

  /** Enable/disable a module on an event; config is validated by the module. */
  async setModule(eventId: string, moduleKey: string, input: z.infer<typeof setModuleSchema>) {
    await this.get(eventId);
    if (!this.registry.get(moduleKey)) {
      throw new NotFoundException(`Unknown module: ${moduleKey}`);
    }
    let config: unknown;
    try {
      config = this.registry.parseConfig(moduleKey, input.config);
    } catch (e) {
      if (e instanceof ZodError) throw new BadRequestException(e.issues);
      throw e;
    }
    await this.assertParticipantsBelong(eventId, moduleKey, config);
    const [row] = await this.db
      .insert(eventModules)
      .values({ eventId, moduleKey, enabled: input.enabled, config })
      .onConflictDoUpdate({
        target: [eventModules.eventId, eventModules.moduleKey],
        set: { enabled: input.enabled, config, updatedAt: new Date() },
      })
      .returning();
    return row;
  }

  /**
   * Fields a module marks as a list of participants (`ui: 'participations'`) may only
   * name participants of this event. Otherwise a config could point at another
   * organizer's participants and the module would show their names.
   */
  private async assertParticipantsBelong(eventId: string, moduleKey: string, config: unknown) {
    const manifest = this.registry.get(moduleKey);
    if (!manifest || typeof config !== 'object' || config === null) return;
    const schema = z.toJSONSchema(manifest.configSchema, { io: 'input', unrepresentable: 'any' }) as {
      properties?: Record<string, { ui?: string }>;
    };
    const ids = Object.entries(schema.properties ?? {})
      .filter(([, p]) => p.ui === 'participations')
      .flatMap(([key]) => {
        const v = (config as Record<string, unknown>)[key];
        return Array.isArray(v) ? (v as string[]) : [];
      });
    if (ids.length === 0) return;
    const found = await this.db
      .select({ id: participations.id })
      .from(participations)
      .where(and(eq(participations.eventId, eventId), inArray(participations.id, ids)));
    if (found.length !== new Set(ids).size) {
      throw new BadRequestException("One of the chosen participants isn't part of this event");
    }
  }

  async enabledModules(eventId: string) {
    return this.db
      .select()
      .from(eventModules)
      .where(and(eq(eventModules.eventId, eventId), eq(eventModules.enabled, true)));
  }

  /**
   * Starts a new draft event from an existing one: same organizer, currency, fees
   * and refund rules, plus (as chosen) its participants, what's on sale and its
   * modules. Sales, orders, codes, module data and time-bound items such as
   * meet & greet slots are never copied; the dates differ, so slots are made again.
   */
  async duplicate(sourceId: string, input: z.infer<typeof duplicateEventSchema>) {
    const source = await this.get(sourceId);
    const notes: string[] = [];

    return this.db.transaction(async (tx) => {
      // Refund cutoff keeps its distance from the start.
      const shift = input.dateStart.getTime() - source.dateStart.getTime();
      const [event] = await tx
        .insert(events)
        .values({
          organizerId: source.organizerId,
          name: input.name ?? `${source.name} (copy)`,
          dateStart: input.dateStart,
          dateEnd: input.dateEnd,
          venue: input.venue ?? source.venue,
          currency: source.currency,
          status: 'draft',
          feePolicy: source.feePolicy,
          refundable: source.refundable,
          refundCutoff: source.refundCutoff ? new Date(source.refundCutoff.getTime() + shift) : null,
          crowdLevel: source.crowdLevel,
          maxOpenOrders: source.maxOpenOrders,
        })
        .returning();

      // old participation id -> new one
      const ids = new Map<string, string>();
      if (input.include.participants) {
        const old = await tx.select().from(participations).where(eq(participations.eventId, sourceId));
        for (const p of old) {
          const [made] = await tx
            .insert(participations)
            .values({
              eventId: event.id,
              profileId: p.profileId,
              role: p.role,
              boothLocation: p.boothLocation,
              status: p.status,
            })
            .returning({ id: participations.id });
          ids.set(p.id, made.id);
        }
      }

      let listingCount = 0;
      if (input.include.listings) {
        const old = await tx
          .select()
          .from(listings)
          .where(
            and(
              eq(listings.eventId, sourceId),
              eq(listings.active, true),
              ne(listings.type, 'meet_greet'),
              isNull(listings.startsAt),
            ),
          );
        // Stock left is not the stock you started with. Add back what orders took.
        const taken = await tx.execute<{ listing_id: string; qty: string }>(sql`
          select item->>'listingId' as listing_id, sum((item->>'qty')::int) as qty
          from ${orders} o, jsonb_array_elements(o.items) item
          where o.event_id = ${sourceId} and o.payment_status in ('pending', 'paid', 'refunded')
          group by 1`);
        const used = new Map(taken.rows.map((r) => [r.listing_id, Number(r.qty)]));
        const rows = old.flatMap(({ id, createdAt: _c, participationId, ...l }) => {
          // An item tied to a participant needs that participant in the copy.
          if (participationId && !ids.has(participationId)) return [];
          return [
            {
              ...l,
              eventId: event.id,
              participationId: participationId ? ids.get(participationId)! : null,
              stockQty: l.stockQty + (used.get(id) ?? 0),
            },
          ];
        });
        if (rows.length > 0) await tx.insert(listings).values(rows);
        listingCount = rows.length;
        if (rows.length < old.length) {
          notes.push(`${old.length - rows.length} item(s) belong to participants you didn't copy, so they were left out.`);
        }
      }

      let moduleCount = 0;
      if (input.include.modules) {
        const old = await tx.select().from(eventModules).where(eq(eventModules.eventId, sourceId));
        for (const m of old) {
          const manifest = this.registry.get(m.moduleKey);
          if (!manifest) continue;
          const config = manifest.remapConfig ? manifest.remapConfig(m.config as never, ids) : m.config;
          // A config that no longer holds up (e.g. stations that weren't copied) comes over switched off.
          let enabled = m.enabled;
          try {
            this.registry.parseConfig(m.moduleKey, config);
          } catch {
            enabled = false;
            notes.push(`${manifest.name} was copied switched off: its settings need new participants. Review it in the Modules tab.`);
          }
          await tx.insert(eventModules).values({ eventId: event.id, moduleKey: m.moduleKey, enabled, config });
          moduleCount++;
          if (m.moduleKey === 'meet-greet' && enabled) {
            notes.push('Meet & greet is on, but its slots are not copied. Add them for the new dates (or use Copy day).');
          }
        }
      }

      return {
        event,
        copied: { participants: ids.size, listings: listingCount, modules: moduleCount },
        notes,
      };
    });
  }
}
