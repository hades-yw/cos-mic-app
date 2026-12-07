import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { CurrentPrincipal, type Principal } from '../auth/principal.js';
import { TenantAccess } from '../auth/tenant-access.service.js';
import { Auth } from '../common/auth.js';
import { Throttle } from '../rate-limit/throttle.decorator.js';
import { parse } from '../common/zod.js';
import { OrdersService } from '../core/orders/orders.service.js';
import {
  checkoutSchema,
  connectPaymentSchema,
  PaymentsService,
} from './payments.service.js';

@Controller()
export class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly orders: OrdersService,
    private readonly tenant: TenantAccess,
  ) {}

  /** Organizer connects their own merchant account. */
  @Auth('admin')
  @Put('organizers/:id/payment')
  async connect(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.tenant.assertOrganizer(principal, id, 'admin');
    return this.payments.connect(id, parse(() => connectPaymentSchema.parse(body)));
  }

  /** Buyer starts payment for their pending order. */
  @Auth('user')
  @Throttle('buyer')
  @Post('orders/:id/checkout')
  async checkout(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal?: Principal,
  ) {
    await this.orders.assertOwner(id, principal!.userId);
    return this.payments.checkout(id, parse(() => checkoutSchema.parse(body)));
  }

  /** Provider webhook. Authenticated by signature, not by session. */
  @Auth('public')
  @Throttle('none')
  @Post('webhooks/payments/hitpay/:organizerId')
  webhook(
    @Param('organizerId', ParseUUIDPipe) organizerId: string,
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Req() req: Request & { rawBody?: Buffer },
  ) {
    if (!req.rawBody) throw new BadRequestException('Missing body');
    return this.payments.handleWebhook(organizerId, headers, req.rawBody);
  }

  @Auth('admin')
  @Post('orders/:id/refund')
  async refund(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentPrincipal() principal?: Principal,
  ) {
    const order = await this.orders.get(id);
    await this.tenant.assertEvent(principal, order.eventId, 'admin');
    return this.payments.refund(id);
  }

  /** Buyer asks for their money back. The event's refund policy decides. */
  @Auth('user')
  @Throttle('buyer')
  @Post('orders/:id/refund-request')
  async requestRefund(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal?: Principal) {
    await this.orders.assertOwner(id, principal!.userId);
    return this.payments.refundByBuyer(id);
  }

  /** Cancel an event and refund every paid order. Re-run to retry failures. */
  @Auth('admin')
  @Post('events/:id/cancel')
  async cancelEvent(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal?: Principal) {
    await this.tenant.assertEvent(principal, id, 'admin');
    return this.payments.cancelEvent(id);
  }

  /** Refund the bookings of a withdrawn listing (e.g. a cancelled meet & greet slot). */
  @Auth('admin')
  @Post('listings/:id/refund-orders')
  async refundListing(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal?: Principal) {
    await this.tenant.assertListing(principal, id, 'admin');
    return this.payments.refundListingOrders(id);
  }
}
