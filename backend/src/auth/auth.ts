import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { betterAuth } from 'better-auth';
import { magicLink, organization } from 'better-auth/plugins';
import { createAccessControl } from 'better-auth/plugins/access';
import {
  adminAc,
  defaultStatements,
  memberAc,
  ownerAc,
} from 'better-auth/plugins/organization/access';
import { Redis } from 'ioredis';
import { db } from '../db/client.js';
import { organizers } from '../db/schema.js';
import { sendMail } from '../mail/mailer.js';
import { magicLinkMail } from '../mail/templates.js';

/** Extra permissions on top of the organization defaults. */
const statement = {
  ...defaultStatements,
  event: ['manage'],
  scan: ['redeem'],
} as const;
const ac = createAccessControl(statement);

/**
 * Organizer roles. owner/admin manage events; gate and booth staff can only
 * scan. Route checks use these role names (see AuthGuard).
 */
export const roles = {
  owner: ac.newRole({ ...ownerAc.statements, event: ['manage'], scan: ['redeem'] }),
  admin: ac.newRole({ ...adminAc.statements, event: ['manage'], scan: ['redeem'] }),
  member: ac.newRole({ ...memberAc.statements }),
  gate: ac.newRole({ scan: ['redeem'] }),
  booth: ac.newRole({ scan: ['redeem'] }),
};

const platformAdmins = (process.env.PLATFORM_ADMIN_EMAILS ?? '')
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

/**
 * With REDIS_URL, Better Auth keeps its login rate-limit counters in Redis so
 * every API server shares them; otherwise they stay per process.
 */
const redis = process.env.REDIS_URL
  ? new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1, enableOfflineQueue: false })
  : undefined;
redis?.on('error', () => {});
const secondaryStorage = redis && {
  get: async (key: string) => {
    try {
      return await redis.get(key);
    } catch {
      return null; // Redis down: let the request through, as the API limiter does.
    }
  },
  set: async (key: string, value: string, ttl?: number) => {
    try {
      if (ttl) await redis.set(key, value, 'EX', ttl);
      else await redis.set(key, value);
    } catch {
      // ignore
    }
  },
  getAndDelete: async (key: string) => {
    try {
      return await redis.getdel(key);
    } catch {
      return null;
    }
  },
  // Atomic: the window is fixed when the counter is first created.
  increment: async (key: string, ttl: number) => {
    try {
      const n = (await redis.eval(
        `local c = redis.call('INCR', KEYS[1])
         if c == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
         return c`,
        1,
        key,
        ttl,
      )) as number;
      return n;
    } catch {
      return 1; // Redis down: count as the first hit, so nobody is locked out.
    }
  },
  delete: async (key: string) => {
    try {
      await redis.del(key);
    } catch {
      // ignore
    }
  },
};

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL ?? 'http://localhost:3000',
  secret: process.env.BETTER_AUTH_SECRET,
  trustedOrigins: (process.env.TRUSTED_ORIGINS ?? 'http://localhost:3001')
    .split(',')
    .map((o) => o.trim()),
  database: drizzleAdapter(db, { provider: 'pg' }),
  emailAndPassword: { enabled: true },
  // Login routes: tight per-address caps. Shared storage (Redis) when configured.
  // IPv6 clients are counted by /64 network, matching the API's own rate limiter.
  advanced: { ipAddress: { ipv6Subnet: 64 } },
  secondaryStorage,
  rateLimit: {
    storage: secondaryStorage ? 'secondary-storage' : 'memory',
    enabled: process.env.RATE_LIMIT !== 'off',
    window: 60,
    max: 100,
    customRules: {
      '/sign-in/email': { window: 60, max: 5 },
      '/sign-up/email': { window: 60, max: 5 },
      '/sign-in/magic-link': { window: 60, max: 3 },
    },
  },
  plugins: [
    organization({
      ac,
      roles,
      // Only platform operators create organizers; staff are invited into them.
      allowUserToCreateOrganization: (user) =>
        platformAdmins.includes(user.email.toLowerCase()),
      organizationHooks: {
        // Every auth organization has a matching Organizer row.
        afterCreateOrganization: async ({ organization: org }) => {
          await db
            .insert(organizers)
            .values({ name: org.name, authOrgId: org.id })
            .onConflictDoNothing();
        },
      },
    }),
    magicLink({
      expiresIn: 300,
      sendMagicLink: async ({ email, url }) => {
        await sendMail(magicLinkMail(email, url));
      },
    }),
  ],
});
