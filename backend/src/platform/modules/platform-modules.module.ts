import { Global, Module } from '@nestjs/common';
import { ModuleRegistry } from './module-registry.service.js';
import { ModulesController } from './modules.controller.js';

@Global()
@Module({
  controllers: [ModulesController],
  providers: [ModuleRegistry],
  exports: [ModuleRegistry],
})
export class PlatformModulesModule {}
