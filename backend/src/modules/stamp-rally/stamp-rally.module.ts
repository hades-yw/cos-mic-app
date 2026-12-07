import { Module, type OnModuleInit } from '@nestjs/common';
import { ModuleRegistry } from '../../platform/modules/module-registry.service.js';
import { stampRallyManifest } from './stamp-rally.manifest.js';
import { StampRallyController } from './stamp-rally.controller.js';
import { StampRallyService } from './stamp-rally.service.js';

/**
 * First plug-in module, and the test of the module contract: it owns its tables
 * and routes, uses the platform's redeemable and event APIs, and registers a
 * manifest. Core code never imports from here.
 */
@Module({
  controllers: [StampRallyController],
  providers: [StampRallyService],
})
export class StampRallyModule implements OnModuleInit {
  constructor(private readonly registry: ModuleRegistry) {}

  onModuleInit(): void {
    this.registry.register(stampRallyManifest);
  }
}
