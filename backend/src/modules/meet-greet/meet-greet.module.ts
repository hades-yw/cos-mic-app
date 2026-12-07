import { Module, type OnModuleInit } from '@nestjs/common';
import { ModuleRegistry } from '../../platform/modules/module-registry.service.js';
import { MeetGreetController } from './meet-greet.controller.js';
import { meetGreetManifest } from './meet-greet.manifest.js';
import { MeetGreetService } from './meet-greet.service.js';

/**
 * Meet & greet slots. Each slot is a platform listing (capacity = stock), so
 * booking, payment, expiry, refunds and QR passes all use the normal order flow.
 */
@Module({
  controllers: [MeetGreetController],
  providers: [MeetGreetService],
})
export class MeetGreetModule implements OnModuleInit {
  constructor(private readonly registry: ModuleRegistry) {}

  onModuleInit(): void {
    this.registry.register(meetGreetManifest);
  }
}
