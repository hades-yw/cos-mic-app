import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { CurrentPrincipal, type Principal } from '../../auth/principal.js';
import { TenantAccess } from '../../auth/tenant-access.service.js';
import { Auth } from '../../common/auth.js';
import { Throttle } from '../../rate-limit/throttle.decorator.js';
import { parse } from '../../common/zod.js';
import { z } from 'zod';
import { createOrderSchema, OrdersService } from './orders.service.js';

const syncBodySchema = z.object({
  scans: z
    .array(z.object({ code: z.string().min(1).max(300), scannedAt: z.coerce.date() }))
    .max(5000),
});

const redeemBodySchema = z.object({ eventId: z.uuid().optional() });

@Controller()
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly tenant: TenantAccess,
  ) {}

  /** Buying needs an account: the order belongs to whoever is signed in. */
  @Auth('user')
  @Throttle('order')
  @Post('events/:id/orders')
  create(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal?: Principal,
  ) {
    return this.orders.create(id, parse(() => createOrderSchema.parse(body)), {
      userId: principal!.userId,
      email: principal!.email,
    });
  }

  /** The signed-in account's own orders. */
  @Auth('user')
  @Throttle('buyer')
  @Get('me/orders')
  mine(@CurrentPrincipal() principal?: Principal) {
    return this.orders.listForUser(principal!.userId);
  }

  /** Only the account that bought it can open an order. */
  @Auth('user')
  @Throttle('buyer')
  @Get('orders/:id')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal?: Principal) {
    return this.orders.getOwned(id, principal!.userId);
  }

  /** The buyer deletes the contact details stored on their order. */
  @Auth('user')
  @Throttle('buyer')
  @Post('orders/:id/erase-contact')
  async eraseContact(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal?: Principal) {
    await this.orders.assertOwner(id, principal!.userId);
    return this.orders.eraseContact(id);
  }

  /** Scanner endpoint. `code` is the QR value. Staff of the owning organizer only. */
  @Auth('staff')
  @Post('redeemables/:code/redeem')
  async redeem(
    @Param('code') code: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal?: Principal,
  ) {
    const { eventId } = parse(() => redeemBodySchema.parse(body ?? {}));
    await this.tenant.assertRedeemable(principal, code, 'staff');
    // The scanning user is recorded from the session, never from the request.
    return this.orders.redeem(code, { staffId: principal!.userId, eventId });
  }

  /** Download before doors open: the public key and every signed code's state. */
  @Auth('staff')
  @Get('events/:id/redeemables/offline-set')
  async offlineSet(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertEvent(principal, id, 'staff');
    return this.orders.offlineSet(id);
  }

  /** Upload scans made offline. Earliest scan wins; conflicts come back for staff. */
  @Auth('staff')
  @Post('events/:id/redeemables/sync')
  async sync(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal?: Principal,
  ) {
    const { scans } = parse(() => syncBodySchema.parse(body));
    await this.tenant.assertEvent(principal, id, 'staff');
    return this.orders.syncScans(id, principal!.userId, scans);
  }

  /** Development stand-in for the payment webhook. Disabled in production. */
  @Auth('public')
  @Throttle('none')
  @Post('dev/orders/:id/pay')
  devPay(@Param('id', ParseUUIDPipe) id: string) {
    // Off unless asked for, so a deployment that forgets NODE_ENV can't mint free tickets.
    if (process.env.ENABLE_DEV_PAY !== 'true') throw new ForbiddenException();
    return this.orders.markPaid(id, 'dev');
  }
}
