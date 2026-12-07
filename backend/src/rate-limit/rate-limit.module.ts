import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { BlockRecorder } from './block-recorder.service.js';
import { CrowdPolicy } from './crowd-policy.service.js';
import { RATE_LIMIT_STORE, RateLimitGuard } from './rate-limit.guard.js';
import { MemoryStore, RedisStore } from './rate-limit.store.js';

/** Import after AuthModule: guards run in registration order and this one reads the signed-in user. */
@Global()
@Module({
  exports: [BlockRecorder],
  providers: [
    CrowdPolicy,
    BlockRecorder,
    {
      provide: RATE_LIMIT_STORE,
      // Redis when configured, so several API servers share one count.
      useFactory: () => (process.env.REDIS_URL ? new RedisStore(process.env.REDIS_URL) : new MemoryStore()),
    },
    { provide: APP_GUARD, useClass: RateLimitGuard },
  ],
})
export class RateLimitModule {}
