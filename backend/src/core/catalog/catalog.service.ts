import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import { DB, type Db } from '../../db/db.module.js';
import { listings, participations, profiles } from '../../db/schema.js';

export const createProfileSchema = z.object({
  type: z.enum(['cosplayer', 'vendor', 'activity_host']),
  displayName: z.string().min(1),
  bio: z.string().optional(),
  photos: z.array(z.string()).default([]),
  contactInfo: z.record(z.string(), z.string()).default({}),
  socialLinks: z.record(z.string(), z.string()).default({}),
});
export const updateProfileSchema = createProfileSchema.partial();

export const createParticipationSchema = z.object({
  profileId: z.uuid(),
  role: z.enum(['vendor', 'cosplayer', 'activity_host', 'sponsor']),
  boothLocation: z.string().optional(),
  status: z.enum(['draft', 'confirmed']).default('draft'),
  /** Copy booth and listings from a past participation. */
  cloneFrom: z.uuid().optional(),
});

/** Quick key-in: only what is needed to put an item on sale. */
export const createListingSchema = z.object({
  type: z.enum(['merch', 'ticket']).default('merch'),
  name: z.string().min(1),
  price: z.number().int().min(0),
  stockQty: z.number().int().min(0),
  photo: z.string().optional(),
  description: z.string().optional(),
});

export const updateListingSchema = createListingSchema
  .omit({ type: true })
  .partial();

@Injectable()
export class CatalogService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async createProfile(input: z.infer<typeof createProfileSchema>) {
    const [row] = await this.db.insert(profiles).values(input).returning();
    return row;
  }

  async updateProfile(id: string, input: z.infer<typeof updateProfileSchema>) {
    const [row] = await this.db
      .update(profiles)
      .set(input)
      .where(eq(profiles.id, id))
      .returning();
    if (!row) throw new NotFoundException(`Profile ${id} not found`);
    return row;
  }

  async getProfile(id: string) {
    const [row] = await this.db.select().from(profiles).where(eq(profiles.id, id));
    if (!row) throw new NotFoundException(`Profile ${id} not found`);
    const history = await this.db
      .select()
      .from(participations)
      .where(eq(participations.profileId, id));
    return { ...row, participations: history };
  }

  async addParticipation(eventId: string, input: z.infer<typeof createParticipationSchema>) {
    const { cloneFrom, ...values } = input;
    return this.db.transaction(async (tx) => {
      let source: typeof participations.$inferSelect | undefined;
      if (cloneFrom) {
        [source] = await tx
          .select()
          .from(participations)
          .where(eq(participations.id, cloneFrom));
        if (!source) throw new NotFoundException(`Participation ${cloneFrom} not found`);
      }
      const [created] = await tx
        .insert(participations)
        .values({
          ...values,
          eventId,
          boothLocation: values.boothLocation ?? source?.boothLocation,
        })
        .returning();
      if (source) {
        const old = await tx
          .select()
          .from(listings)
          .where(
            and(
              eq(listings.participationId, source.id),
              // Slots belong to the meet & greet module, and withdrawn items stay withdrawn.
              eq(listings.active, true),
              ne(listings.type, 'meet_greet'),
            ),
          );
        if (old.length) {
          await tx.insert(listings).values(
            old.map(({ id: _id, createdAt: _c, ...l }) => ({
              ...l,
              eventId,
              participationId: created.id,
            })),
          );
        }
      }
      return created;
    });
  }

  listParticipations(eventId: string) {
    return this.db
      .select()
      .from(participations)
      .where(eq(participations.eventId, eventId));
  }

  async addListing(participationId: string, input: z.infer<typeof createListingSchema>) {
    const [p] = await this.db
      .select()
      .from(participations)
      .where(eq(participations.id, participationId));
    if (!p) throw new NotFoundException(`Participation ${participationId} not found`);
    const [row] = await this.db
      .insert(listings)
      .values({ ...input, eventId: p.eventId, participationId })
      .returning();
    return row;
  }

  /** General listing not tied to a participant, e.g. entry tickets. */
  async addEventListing(eventId: string, input: z.infer<typeof createListingSchema>) {
    const [row] = await this.db
      .insert(listings)
      .values({ ...input, eventId, participationId: null })
      .returning();
    return row;
  }

  async updateListing(id: string, input: z.infer<typeof updateListingSchema>) {
    const [row] = await this.db
      .update(listings)
      .set(input)
      .where(eq(listings.id, id))
      .returning();
    if (!row) throw new NotFoundException(`Listing ${id} not found`);
    return row;
  }

  listProfiles() {
    return this.db.select().from(profiles).orderBy(profiles.displayName);
  }

  listListings(eventId: string) {
    // Withdrawn listings (e.g. cancelled slots) are not shown or sold.
    return this.db
      .select()
      .from(listings)
      .where(and(eq(listings.eventId, eventId), eq(listings.active, true)));
  }
}
