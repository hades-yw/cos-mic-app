import { SetMetadata } from '@nestjs/common';
import type { TierName } from './tiers.js';

export const THROTTLE_TIER = 'throttle_tier';

/**
 * Picks a route's rate limit. Without it: public routes use the "public" tier,
 * staff and admin routes the per-person "staff" tier. `none` skips limiting, for
 * routes already authenticated by signature (payment webhooks).
 */
export const Throttle = (tier: TierName) => SetMetadata(THROTTLE_TIER, tier);
