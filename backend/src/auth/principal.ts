import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

export interface Membership {
  /** Better Auth organization id (Organizer.authOrgId). */
  organizationId: string;
  role: string;
}

/** The signed-in user and their organizer memberships, set by AuthGuard. */
export interface Principal {
  userId: string;
  email: string;
  memberships: Membership[];
}

export type RequestWithPrincipal = Request & { principal?: Principal };

/** Injects the principal (undefined on public routes without a session). */
export const CurrentPrincipal = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): Principal | undefined =>
    ctx.switchToHttp().getRequest<RequestWithPrincipal>().principal,
);
