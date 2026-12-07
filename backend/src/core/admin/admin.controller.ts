import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentPrincipal, type Principal } from '../../auth/principal.js';
import { TenantAccess } from '../../auth/tenant-access.service.js';
import { Auth } from '../../common/auth.js';
import { parse } from '../../common/zod.js';
import { AdminService, addMemberSchema } from './admin.service.js';

@Controller()
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly tenant: TenantAccess,
  ) {}

  /** Who am I, and which organizers do I work for? Works signed out too. */
  @Auth('public')
  @Get('me')
  me(@CurrentPrincipal() principal?: Principal) {
    return this.admin.me(principal);
  }

  /** Staff need the event list to pick which event they are scanning. */
  @Auth('staff')
  @Get('organizers/:id/events')
  async events(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertOrganizer(principal, id, 'staff');
    return this.admin.listEvents(id);
  }

  @Auth('admin')
  @Get('events/:id/blocked')
  async blocked(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertEvent(principal, id, 'admin');
    return this.admin.blockedRequests(id);
  }

  @Auth('admin')
  @Get('events/:id/summary')
  async summary(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertEvent(principal, id, 'admin');
    return this.admin.summary(id);
  }

  @Auth('admin')
  @Get('events/:id/orders')
  async orders(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('status') status?: string,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertEvent(principal, id, 'admin');
    return this.admin.listOrders(id, status);
  }

  @Auth('admin')
  @Get('organizers/:id/members')
  async members(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertOrganizer(principal, id, 'admin');
    return this.admin.listMembers(id);
  }

  @Auth('admin')
  @Post('organizers/:id/members')
  async addMember(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertOrganizer(principal, id, 'admin');
    return this.admin.addMember(id, parse(() => addMemberSchema.parse(body)), principal!.userId);
  }

  @Auth('admin')
  @Delete('organizers/:id/members/:memberId')
  async removeMember(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId') memberId: string,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertOrganizer(principal, id, 'admin');
    return this.admin.removeMember(id, memberId);
  }

  @Auth('admin')
  @Get('organizers/:id/invitations')
  async invitations(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertOrganizer(principal, id, 'admin');
    return this.admin.listInvitations(id);
  }

  @Auth('admin')
  @Delete('organizers/:id/invitations/:invitationId')
  async revokeInvitation(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('invitationId') invitationId: string,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertOrganizer(principal, id, 'admin');
    return this.admin.revokeInvitation(id, invitationId);
  }
}
