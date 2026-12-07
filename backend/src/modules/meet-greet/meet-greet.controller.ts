import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentPrincipal, type Principal } from '../../auth/principal.js';
import { TenantAccess } from '../../auth/tenant-access.service.js';
import { Auth } from '../../common/auth.js';
import { parse } from '../../common/zod.js';
import { copyDaySchema, createSlotSchema, MeetGreetService } from './meet-greet.service.js';

@Controller('events/:eventId/m/meet-greet')
export class MeetGreetController {
  constructor(
    private readonly service: MeetGreetService,
    private readonly tenant: TenantAccess,
  ) {}

  /** What attendees can book. */
  @Auth('public')
  @Get('slots')
  list(@Param('eventId', ParseUUIDPipe) eventId: string) {
    return this.service.list(eventId);
  }

  /** Admin view, including cancelled slots. */
  @Auth('admin')
  @Get('admin/slots')
  async adminList(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertEvent(principal, eventId, 'admin');
    return this.service.list(eventId, true);
  }

  @Auth('admin')
  @Post('slots')
  async create(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertEvent(principal, eventId, 'admin');
    return this.service.create(eventId, parse(() => createSlotSchema.parse(body)));
  }

  /** Repeat a day's slots on another day. */
  @Auth('admin')
  @Post('slots/copy-day')
  async copyDay(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertEvent(principal, eventId, 'admin');
    return this.service.copyDay(eventId, parse(() => copyDaySchema.parse(body)));
  }

  @Auth('admin')
  @Post('slots/:slotId/cancel')
  async cancel(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('slotId', ParseUUIDPipe) slotId: string,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertEvent(principal, eventId, 'admin');
    return this.service.cancel(eventId, slotId);
  }
}
