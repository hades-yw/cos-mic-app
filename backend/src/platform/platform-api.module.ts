import { Global, Module } from '@nestjs/common';
import { PlatformEvents } from './events/platform-events.service.js';
import { ListingsApi } from './listings/listings.service.js';
import { RedeemablesService } from './redeemables/redeemables.service.js';

/** The platform APIs available to every plug-in module. */
@Global()
@Module({
  providers: [PlatformEvents, RedeemablesService, ListingsApi],
  exports: [PlatformEvents, RedeemablesService, ListingsApi],
})
export class PlatformApiModule {}
