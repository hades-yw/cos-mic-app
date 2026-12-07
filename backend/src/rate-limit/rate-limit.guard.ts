import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import { AUTH_ROLE, type AuthRole } from '../common/auth.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { BlockRecorder } from './block-recorder.service.js';
import { clientKey } from './client-key.js';
import { CrowdPolicy } from './crowd-policy.service.js';
import { type RateLimitStore } from './rate-limit.store.js';
import { THROTTLE_TIER } from './throttle.decorator.js';
import { rateLimitingOn, tierConfig, type TierName } from './tiers.js';

export const RATE_LIMIT_STORE = Symbol('RATE_LIMIT_STORE');

/**
 * Global request limiter. Runs after the auth guard, so staff are counted by
 * person. If the store is down it lets requests through and logs, because losing
 * the limiter must not take ticket sales or the gate down with it.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly log = new Logger(RateLimitGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly crowd: CrowdPolicy,
    private readonly blocks: BlockRecorder,
    @Inject(RATE_LIMIT_STORE) private readonly store: RateLimitStore,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!rateLimitingOn()) return true;
    const targets = [context.getHandler(), context.getClass()];
    const explicit = this.reflector.getAllAndOverride<TierName | undefined>(THROTTLE_TIER, targets);
    if (explicit === 'none') return true;
    const role = this.reflector.getAllAndOverride<AuthRole | undefined>(AUTH_ROLE, targets);
    const tierName = explicit ?? (role === 'public' || !role ? 'public' : 'staff');
    const tier = tierConfig(tierName);

    const req = context.switchToHttp().getRequest<RequestWithPrincipal>();
    const res = context.switchToHttp().getResponse<Response>();
    // IPv6 clients are counted by /64 network (see clientKey).
    const who = tier.by === 'user' ? (req.principal?.userId ?? clientKey(req.ip)) : clientKey(req.ip);
    // Staff tiers don't scale with the crowd, but the event is still looked up so blocks can be attributed.
    const { eventId, multiplier } = await this.crowd.resolve(req);
    const max = tier.max * (tier.crowd ? multiplier : 1);

    try {
      const { count, ttl } = await this.store.hit(`rl:${tierName}:${who}`, tier.windowSec);
      res.setHeader('RateLimit-Limit', String(max));
      res.setHeader('RateLimit-Remaining', String(Math.max(0, max - count)));
      if (count > max) {
        res.setHeader('Retry-After', String(ttl));
        this.blocks.record({ eventId, tier: tierName, who });
        throw new HttpException(
          { statusCode: 429, message: `Too many requests. Try again in ${ttl} seconds.` },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    } catch (e) {
      if (e instanceof HttpException) throw e;
      this.log.error('Rate limit store unavailable; letting the request through', e);
    }
    return true;
  }
}
