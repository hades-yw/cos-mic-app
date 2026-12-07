import { z } from 'zod';
import type { ModuleManifest } from '../../platform/modules/module-contract.js';

export const stampRallyConfigSchema = z
  .object({
    /** Participations acting as stamp stations, in visiting order if `ordered`. */
    stationParticipationIds: z
      .array(z.uuid())
      .min(1, 'Pick at least one station')
      .meta({
        title: 'Stamp stations',
        description: 'Who gives out a stamp. Their order is the visiting order if you turn that on below.',
        ui: 'participations',
        roles: ['activity_host', 'vendor', 'cosplayer', 'sponsor'],
      }),
    /** Stamps needed to complete a card. */
    requiredStamps: z.number().int().positive().meta({
      title: 'Stamps needed to win',
      description: 'Cannot be more than the number of stations.',
    }),
    /** Whether stations must be visited in the listed order. */
    ordered: z.boolean().default(false).meta({
      title: 'Stations must be visited in order',
    }),
    /**
     * attendee: anyone can open a card.
     * order: only a paid order of this event can open one (one card per order).
     */
    cardScope: z.enum(['attendee', 'order']).default('attendee').meta({
      title: 'Who can join',
      enumLabels: {
        attendee: 'Anyone with the link',
        order: 'Ticket holders only (one card per order)',
      },
    }),
    /** What staff see when the prize is scanned. */
    prizeName: z.string().min(1).default('Stamp rally prize').meta({
      title: 'Prize name',
      description: 'What staff see when the prize is scanned.',
    }),
  })
  .refine((c) => c.requiredStamps <= c.stationParticipationIds.length, {
    message: 'requiredStamps cannot exceed the number of stations',
    path: ['requiredStamps'],
  });

export type StampRallyConfig = z.infer<typeof stampRallyConfigSchema>;

export const STAMP_RALLY_KEY = 'stamp-rally';

export const stampRallyManifest: ModuleManifest<StampRallyConfig> = {
  key: STAMP_RALLY_KEY,
  name: 'Stamp rally',
  version: '0.2.0',
  description: 'Attendees collect stamps at your stations and win a prize.',
  configSchema: stampRallyConfigSchema,
  // Any participant can be a station (a booth, a cosplayer, a sponsor), so no role is required.
  requiredRoles: [],
  permissions: ['redeemable.issue', 'attendee.read'],
  ui: {
    customerTab: true,
    adminSettingsPanel: true,
    staffScanAction: true,
  },
  // Marks the card's prize as collected when its code is scanned at the prize counter.
  subscribesTo: ['redeemable.redeemed'],
  // Stations are this event's participations, so a copy points at the copied ones.
  remapConfig(config, ids) {
    const stationParticipationIds = config.stationParticipationIds.flatMap((id) => {
      const mapped = ids.get(id);
      return mapped ? [mapped] : [];
    });
    return {
      ...config,
      stationParticipationIds,
      requiredStamps: Math.min(config.requiredStamps, Math.max(stationParticipationIds.length, 1)),
    };
  },
};
