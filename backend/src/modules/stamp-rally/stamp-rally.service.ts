import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { DB, type Db } from '../../db/db.module.js';
import { eventModules, orders, participations, profiles, redeemables } from '../../db/schema.js';
import {
  PlatformEvents,
  type RedeemedPayload,
} from '../../platform/events/platform-events.service.js';
import { RedeemablesService } from '../../platform/redeemables/redeemables.service.js';
import { STAMP_RALLY_KEY, stampRallyConfigSchema, type StampRallyConfig } from './stamp-rally.manifest.js';
import { stampRallyCards, stampRallyStamps } from './schema.js';

export const createCardSchema = z.object({ orderId: z.uuid().optional() });
export const stampSchema = z.object({
  cardToken: z.string().min(1),
  stationParticipationId: z.uuid(),
});

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

@Injectable()
export class StampRallyService implements OnModuleInit {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly redeemables: RedeemablesService,
    private readonly bus: PlatformEvents,
  ) {}

  onModuleInit(): void {
    this.bus.on('redeemable.redeemed', (r) => this.onRedeemed(r));
  }

  /** The rally must be switched on for the event; returns its settings. */
  private async config(eventId: string): Promise<StampRallyConfig> {
    const [row] = await this.db
      .select()
      .from(eventModules)
      .where(and(eq(eventModules.eventId, eventId), eq(eventModules.moduleKey, STAMP_RALLY_KEY)));
    if (!row?.enabled) throw new ConflictException("The stamp rally isn't running at this event");
    return stampRallyConfigSchema.parse(row.config);
  }

  private newToken() {
    return randomBytes(18).toString('base64url');
  }

  /** Opens a card for the signed-in account. Idempotent: per order in `order` scope, per account otherwise. */
  async createCard(eventId: string, input: z.infer<typeof createCardSchema>, userId: string) {
    const cfg = await this.config(eventId);
    let orderId: string | undefined;
    if (cfg.cardScope === 'order') {
      if (!input.orderId) throw new BadRequestException('Open your stamp card from your paid order');
      const [order] = await this.db
        .select()
        .from(orders)
        .where(and(eq(orders.id, input.orderId), eq(orders.eventId, eventId)));
      // An order belongs to the account that bought it, so only that account can open its card.
      if (!order || order.userId !== userId) throw new NotFoundException('Order not found');
      if (order.paymentStatus !== 'paid') {
        throw new ConflictException('Your order must be paid before you can join');
      }
      orderId = order.id;
    }

    const [created] = await this.db
      .insert(stampRallyCards)
      .values({ eventId, orderId, userId, token: this.newToken() })
      // Lost a race for the same order or account: fall through and return the existing card.
      .onConflictDoNothing()
      .returning();
    if (created) return { token: created.token };
    const [existing] = await this.db
      .select()
      .from(stampRallyCards)
      .where(
        orderId
          ? eq(stampRallyCards.orderId, orderId)
          : and(
              eq(stampRallyCards.eventId, eventId),
              eq(stampRallyCards.userId, userId),
              isNull(stampRallyCards.orderId),
            ),
      );
    return { token: existing.token };
  }

  /** Station names in the configured order. */
  private async stationInfo(db: Db | Tx, ids: string[]) {
    const rows = await db
      .select({
        id: participations.id,
        name: profiles.displayName,
        booth: participations.boothLocation,
      })
      .from(participations)
      .innerJoin(profiles, eq(profiles.id, participations.profileId))
      .where(inArray(participations.id, ids));
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.map((id) => ({
      participationId: id,
      name: byId.get(id)?.name ?? 'Station',
      booth: byId.get(id)?.booth ?? null,
    }));
  }

  /** What the attendee sees: progress, stations, and the prize once earned. */
  async view(eventId: string, token: string, userId: string) {
    const [card] = await this.db
      .select()
      .from(stampRallyCards)
      .where(and(eq(stampRallyCards.token, token), eq(stampRallyCards.eventId, eventId)));
    // Only the account that owns the card can open it.
    if (!card || card.userId !== userId) throw new NotFoundException('Card not found');
    const cfg = await this.config(eventId);

    const stamps = await this.db
      .select()
      .from(stampRallyStamps)
      .where(eq(stampRallyStamps.cardId, card.id));
    const done = new Set(stamps.map((s) => s.stationParticipationId));
    const stations = (await this.stationInfo(this.db, cfg.stationParticipationIds)).map((s) => ({
      ...s,
      stamped: done.has(s.participationId),
    }));

    let prize: { qrValue: string; name: string; collected: boolean } | null = null;
    if (card.prizeRedeemableId) {
      const [r] = await this.db
        .select()
        .from(redeemables)
        .where(eq(redeemables.id, card.prizeRedeemableId));
      if (r) prize = { qrValue: r.qrValue, name: cfg.prizeName, collected: r.status === 'redeemed' };
    }
    return {
      token: card.token,
      required: cfg.requiredStamps,
      ordered: cfg.ordered,
      count: stamps.length,
      completed: Boolean(card.completedAt),
      stations,
      prize,
    };
  }

  /** Stations staff can choose from on the scan screen. */
  async stations(eventId: string) {
    const cfg = await this.config(eventId);
    return this.stationInfo(this.db, cfg.stationParticipationIds);
  }

  /**
   * Stamps a card at a station. The card row is locked first, so two stamps for
   * the same card are handled one after the other: the card completes (and the
   * prize is issued) exactly once, even if the last stamps arrive together.
   */
  async stamp(eventId: string, input: z.infer<typeof stampSchema>, staffId: string) {
    const cfg = await this.config(eventId);
    if (!cfg.stationParticipationIds.includes(input.stationParticipationId)) {
      throw new BadRequestException('That station is not part of the rally');
    }
    const stationName = async (tx: Tx, id: string) =>
      (await this.stationInfo(tx, [id]))[0].name;

    return this.db.transaction(async (tx) => {
      const [card] = await tx
        .select()
        .from(stampRallyCards)
        .where(and(eq(stampRallyCards.token, input.cardToken), eq(stampRallyCards.eventId, eventId)))
        .for('update');
      if (!card) throw new NotFoundException('Unknown card');
      if (card.completedAt) throw new ConflictException('This card is already complete');

      const stamps = await tx
        .select()
        .from(stampRallyStamps)
        .where(eq(stampRallyStamps.cardId, card.id));
      if (stamps.some((s) => s.stationParticipationId === input.stationParticipationId)) {
        throw new ConflictException('Already stamped at this station');
      }
      if (cfg.ordered) {
        const expected = cfg.stationParticipationIds[stamps.length];
        if (input.stationParticipationId !== expected) {
          throw new ConflictException(`Wrong order. Next station is ${await stationName(tx, expected)}`);
        }
      }

      await tx.insert(stampRallyStamps).values({
        cardId: card.id,
        stationParticipationId: input.stationParticipationId,
        stampedBy: staffId,
      });
      const count = stamps.length + 1;
      const completed = count >= cfg.requiredStamps;

      if (completed) {
        const prize = await this.redeemables.issue(
          {
            eventId,
            issuerModule: STAMP_RALLY_KEY,
            kind: 'stamp_prize',
            payload: { name: cfg.prizeName, cardId: card.id },
          },
          tx,
        );
        await tx
          .update(stampRallyCards)
          .set({ completedAt: new Date(), prizeRedeemableId: prize.id })
          .where(eq(stampRallyCards.id, card.id));
      }
      return {
        station: await stationName(tx, input.stationParticipationId),
        count,
        required: cfg.requiredStamps,
        completed,
      };
    });
  }

  /** Platform event: the prize code was scanned at the prize counter. */
  private async onRedeemed(r: RedeemedPayload): Promise<void> {
    if (r.issuerModule !== STAMP_RALLY_KEY) return;
    await this.db
      .update(stampRallyCards)
      .set({ prizeCollectedAt: new Date() })
      .where(eq(stampRallyCards.prizeRedeemableId, r.id));
  }
}
