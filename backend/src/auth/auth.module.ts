import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard } from './auth.guard.js';
import { TenantAccess } from './tenant-access.service.js';

@Global()
@Module({
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }, TenantAccess],
  exports: [TenantAccess],
})
export class AuthModule {}
