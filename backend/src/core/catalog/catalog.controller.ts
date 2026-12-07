import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { CurrentPrincipal, type Principal } from '../../auth/principal.js';
import { TenantAccess } from '../../auth/tenant-access.service.js';
import { Auth } from '../../common/auth.js';
import { parse } from '../../common/zod.js';
import {
  CatalogService,
  createListingSchema,
  createParticipationSchema,
  createProfileSchema,
  updateListingSchema,
  updateProfileSchema,
} from './catalog.service.js';

@Controller()
export class CatalogController {
  constructor(
    private readonly catalog: CatalogService,
    private readonly tenant: TenantAccess,
  ) {}

  @Auth('admin')
  @Post('profiles')
  createProfile(@Body() body: unknown) {
    return this.catalog.createProfile(parse(() => createProfileSchema.parse(body)));
  }

  @Auth('admin')
  @Patch('profiles/:id')
  updateProfile(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.catalog.updateProfile(id, parse(() => updateProfileSchema.parse(body)));
  }

  @Auth('admin')
  @Get('profiles')
  listProfiles() {
    return this.catalog.listProfiles();
  }

  @Auth('public')
  @Get('profiles/:id')
  getProfile(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.getProfile(id);
  }

  @Auth('admin')
  @Post('events/:id/participations')
  async addParticipation(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertEvent(principal, id, 'admin');
    return this.catalog.addParticipation(
      id,
      parse(() => createParticipationSchema.parse(body)),
    );
  }

  @Auth('public')
  @Get('events/:id/participations')
  listParticipations(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.listParticipations(id);
  }

  @Auth('admin')
  @Post('participations/:id/listings')
  async addListing(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertParticipation(principal, id, 'admin');
    return this.catalog.addListing(id, parse(() => createListingSchema.parse(body)));
  }

  @Auth('admin')
  @Post('events/:id/listings')
  async addEventListing(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertEvent(principal, id, 'admin');
    return this.catalog.addEventListing(id, parse(() => createListingSchema.parse(body)));
  }

  @Auth('admin')
  @Patch('listings/:id')
  async updateListing(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertListing(principal, id, 'admin');
    return this.catalog.updateListing(id, parse(() => updateListingSchema.parse(body)));
  }

  @Auth('public')
  @Get('events/:id/listings')
  listListings(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.listListings(id);
  }
}
