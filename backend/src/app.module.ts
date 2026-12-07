import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AdminModule } from './core/admin/admin.module.js';
import { AuthModule } from './auth/auth.module.js';
import { DbModule } from './db/db.module.js';
import { EventsModule } from './core/events/events.module.js';
import { CatalogModule } from './core/catalog/catalog.module.js';
import { RateLimitModule } from './rate-limit/rate-limit.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { OrdersModule } from './core/orders/orders.module.js';
import { PlatformApiModule } from './platform/platform-api.module.js';
import { PlatformModulesModule } from './platform/modules/platform-modules.module.js';
import { MeetGreetModule } from './modules/meet-greet/meet-greet.module.js';
import { StampRallyModule } from './modules/stamp-rally/stamp-rally.module.js';

@Module({
  // Plug-in modules are listed here; each registers its manifest on init.
  imports: [
    DbModule,
    AuthModule,
    RateLimitModule,
    PlatformApiModule,
    PlatformModulesModule,
    EventsModule,
    AdminModule,
    CatalogModule,
    OrdersModule,
    PaymentsModule,
    StampRallyModule,
    MeetGreetModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
