import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentPrincipal, type Principal } from '../../auth/principal.js';
import { TenantAccess } from '../../auth/tenant-access.service.js';
import { Auth } from '../../common/auth.js';
import { parse } from '../../common/zod.js';
import { createCardSchema, StampRallyService, stampSchema } from './stamp-rally.service.js';

/** Module routes live under /events/:id/m/<module key>/. */
@Controller('events/:eventId/m/stamp-rally')
export class StampRallyController {
  constructor(
    private readonly rally: StampRallyService,
    private readonly tenant: TenantAccess,
  ) {}

  /** A signed-in attendee opens their stamp card. */
  @Auth('user')
  @Post('cards')
  createCard(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal?: Principal,
  ) {
    return this.rally.createCard(eventId, parse(() => createCardSchema.parse(body ?? {})), principal!.userId);
  }

  /** Only the account that owns the card can view it. */
  @Auth('user')
  @Get('cards/:token')
  view(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Param('token') token: string,
    @CurrentPrincipal() principal?: Principal,
  ) {
    return this.rally.view(eventId, token, principal!.userId);
  }

  @Auth('staff')
  @Get('stations')
  async stations(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertEvent(principal, eventId, 'staff');
    return this.rally.stations(eventId);
  }

  /** Station staff scan an attendee's card. */
  @Auth('staff')
  @Post('stamps')
  async stamp(
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertEvent(principal, eventId, 'staff');
    return this.rally.stamp(eventId, parse(() => stampSchema.parse(body)), principal!.userId);
  }
}
