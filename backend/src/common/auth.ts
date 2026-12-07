import { SetMetadata } from '@nestjs/common';

/**
 * Seam for authentication. Endpoints declare who may call them; no guard
 * enforces it yet. When auth lands, one global guard reads this metadata.
 */
/** user: any signed-in account (attendees included). */
export type AuthRole = 'public' | 'user' | 'admin' | 'staff' | 'creator';

export const AUTH_ROLE = 'auth_role';
export const Auth = (role: AuthRole) => SetMetadata(AUTH_ROLE, role);
