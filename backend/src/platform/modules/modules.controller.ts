import { Controller, Get } from '@nestjs/common';
import { z } from 'zod';
import { Auth } from '../../common/auth.js';
import { ModuleRegistry } from './module-registry.service.js';

@Controller('modules')
export class ModulesController {
  constructor(private readonly registry: ModuleRegistry) {}

  /** Lists installed modules so the admin can offer them per event. */
  @Auth('public')
  @Get()
  list() {
    return this.registry.list().map(({ configSchema, remapConfig: _, ...manifest }) => ({
      ...manifest,
      // The admin builds the module's settings form from this.
      settings: z.toJSONSchema(configSchema, { io: 'input', unrepresentable: 'any' }),
    }));
  }
}
