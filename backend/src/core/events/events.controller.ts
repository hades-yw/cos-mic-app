import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { CurrentPrincipal, type Principal } from '../../auth/principal.js';
import { TenantAccess } from '../../auth/tenant-access.service.js';
import { Auth } from '../../common/auth.js';
import { parse } from '../../common/zod.js';
import {
  createEventSchema,
  duplicateEventSchema,
  EventsService,
  setModuleSchema,
  updateEventSchema,
} from './events.service.js';

@Controller('events')
export class EventsController {
  constructor(
    private readonly events: EventsService,
    private readonly tenant: TenantAccess,
  ) {}

  @Auth('admin')
  @Post()
  async create(@Body() body: unknown, @CurrentPrincipal() principal?: Principal) {
    const input = parse(() => createEventSchema.parse(body));
    await this.tenant.assertOrganizer(principal, input.organizerId, 'admin');
    return this.events.create(input);
  }

  /** Start a new draft event from an existing one. */
  @Auth('admin')
  @Post(':id/duplicate')
  async duplicate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertEvent(principal, id, 'admin');
    return this.events.duplicate(id, parse(() => duplicateEventSchema.parse(body)));
  }

  @Auth('admin')
  @Patch(':id')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertEvent(principal, id, 'admin');
    return this.events.update(id, parse(() => updateEventSchema.parse(body)));
  }

  @Auth('public')
  @Get()
  list(@Query('filter') filter?: 'upcoming' | 'past') {
    return this.events.list(filter);
  }

  /** Standing merch shops (not tied to an event). Declared before `:id`. */
  @Auth('public')
  @Get('stores')
  stores() {
    return this.events.stores();
  }

  @Auth('public')
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.events.get(id);
  }

  @Auth('public')
  @Get(':id/modules')
  modules(@Param('id', ParseUUIDPipe) id: string) {
    return this.events.listModules(id);
  }

  @Auth('admin')
  @Put(':id/modules/:key')
  async setModule(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('key') key: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertEvent(principal, id, 'admin');
    return this.events.setModule(
      id,
      key,
      parse(() => {
        const input = setModuleSchema.parse(body);
        return input;
      }),
    );
  }
}
