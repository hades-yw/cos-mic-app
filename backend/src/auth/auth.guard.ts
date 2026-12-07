import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { eq } from 'drizzle-orm';
import { fromNodeHeaders } from 'better-auth/node';
import { AUTH_ROLE, type AuthRole } from '../common/auth.js';
import { DB, type Db } from '../db/db.module.js';
import { member } from '../db/auth-schema.js';
import { auth } from './auth.js';
import type { Principal, RequestWithPrincipal } from './principal.js';

/** Organizer roles allowed at each access level. */
export const ROLES_FOR: Record<'admin' | 'staff', string[]> = {
  admin: ['owner', 'admin'],
  staff: ['owner', 'admin', 'gate', 'booth'],
};

/**
 * Global guard enforcing the @Auth tags. Untagged routes are denied, so a
 * forgotten tag fails closed. Which organizer a route may touch is checked
 * separately by TenantAccess.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(DB) private readonly db: Db,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<AuthRole | undefined>(
      AUTH_ROLE,
      [context.getHandler(), context.getClass()],
    );
    if (!required) throw new ForbiddenException('Route has no access rule');

    const req = context.switchToHttp().getRequest<RequestWithPrincipal>();
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (session) {
      const rows = await this.db
        .select()
        .from(member)
        .where(eq(member.userId, session.user.id));
      const principal: Principal = {
        userId: session.user.id,
        email: session.user.email,
        memberships: rows.map((m) => ({
          organizationId: m.organizationId,
          role: m.role,
        })),
      };
      req.principal = principal;
    }

    if (required === 'public') return true;
    if (!req.principal) throw new UnauthorizedException();
    if (required === 'creator') {
      throw new ForbiddenException('Creator access is not available yet');
    }
    // Any signed-in account, whether or not it works for an organizer.
    if (required === 'user') return true;
    const allowed = ROLES_FOR[required];
    if (!req.principal.memberships.some((m) => allowed.includes(m.role))) {
      throw new ForbiddenException();
    }
    return true;
  }
}
