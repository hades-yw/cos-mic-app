export type TierName = 'order' | 'buyer' | 'public' | 'staff' | 'none';

export interface Tier {
  /** Requests allowed per window. */
  max: number;
  windowSec: number;
  /** ip: shared by everyone behind one address. user: per signed-in person. */
  by: 'ip' | 'user';
  /** Scaled up by the event's crowd level. */
  crowd: boolean;
}

/**
 * Defaults assume a few hundred people on one venue network. Override a tier's
 * ceiling with RATE_LIMIT_<TIER>=number; an event can scale the crowd tiers up
 * with its crowd level (see CROWD_MULTIPLIER).
 */
const DEFAULTS: Record<Exclude<TierName, 'none'>, Tier> = {
  /** Creating an order holds stock for 15 minutes, so keep it tight. */
  order: { max: 10, windowSec: 60, by: 'ip', crowd: true },
  /** Looking up, paying, refunding or erasing a specific order. */
  buyer: { max: 30, windowSec: 60, by: 'ip', crowd: true },
  /** Everything else anyone can read. */
  public: { max: 120, windowSec: 60, by: 'ip', crowd: true },
  /** Gate, booth and admin staff. Per person, since a venue's staff share one address. */
  staff: { max: 300, windowSec: 60, by: 'user', crowd: false },
};

export function tierConfig(name: Exclude<TierName, 'none'>): Tier {
  const override = Number(process.env[`RATE_LIMIT_${name.toUpperCase()}`]);
  const base = DEFAULTS[name];
  return Number.isFinite(override) && override > 0 ? { ...base, max: override } : base;
}

export const CROWD_LEVELS = ['normal', 'large', 'massive'] as const;
export type CrowdLevel = (typeof CROWD_LEVELS)[number];

/** normal: a few hundred on one network. large: a couple of thousand. massive: many thousands. */
export const CROWD_MULTIPLIER: Record<CrowdLevel, number> = { normal: 1, large: 5, massive: 20 };

/** Off in tests and local scripts (RATE_LIMIT=off). On everywhere else, so forgetting to set anything fails safe. */
export const rateLimitingOn = () => process.env.RATE_LIMIT !== 'off';
