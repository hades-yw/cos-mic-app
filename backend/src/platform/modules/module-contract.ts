import type { ZodType } from 'zod';

/** Roles a Profile can hold on an Event (Participation.role). */
export type ParticipationRole =
  | 'vendor'
  | 'cosplayer'
  | 'activity_host'
  | 'sponsor';

/** Platform events a module may subscribe to. */
export type PlatformEventName =
  | 'order.paid'
  | 'redeemable.redeemed'
  | 'participation.added'
  | 'attendee.checked_in';

/** Capabilities a module must declare; the platform enforces them. */
export type ModulePermission =
  | 'redeemable.issue'
  | 'listing.create'
  | 'redeemable.redeem'
  | 'attendee.read'
  | 'notification.send';

/** UI extension points a module can fill. */
export interface ModuleUiSlots {
  customerTab?: boolean;
  eventPageWidget?: boolean;
  adminSettingsPanel?: boolean;
  staffScanAction?: boolean;
}

/** Everything the platform needs to know about a plug-and-play module. */
export interface ModuleManifest<TConfig = unknown> {
  key: string;
  name: string;
  version: string;
  /** One line shown on the module's card in the admin. */
  description?: string;
  /**
   * Validates the per-event config an organizer fills in. The admin builds its
   * settings form from this schema, so describe each field with `.meta()`:
   * `title` (label), `description` (help text), `enumLabels` (readable names for
   * enum values), and for a list of participants `ui: 'participations'` with
   * `roles` (who may be picked). Plain strings, numbers, booleans and enums need
   * nothing more.
   */
  configSchema: ZodType<TConfig>;
  /** Participation roles this module needs on the event. */
  requiredRoles: ParticipationRole[];
  permissions: ModulePermission[];
  ui: ModuleUiSlots;
  /** Platform events this module listens to. */
  subscribesTo: PlatformEventName[];
  /**
   * When an event is duplicated, rewrites this module's config for the copy.
   * `ids` maps old participation ids to the new ones. Omit it if the config
   * holds nothing event-specific.
   */
  remapConfig?(config: TConfig, ids: Map<string, string>): TConfig;
}

/** Persisted per event: which modules are on, and how they are configured. */
export interface EventModule {
  eventId: string;
  moduleKey: string;
  enabled: boolean;
  config: unknown;
}
