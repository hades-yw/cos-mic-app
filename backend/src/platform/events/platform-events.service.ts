import { Injectable, Logger } from '@nestjs/common';
import type { PlatformEventName } from '../modules/module-contract.js';

/** Minimal shape modules rely on; kept loose so modules don't depend on table types. */
export interface RedeemedPayload {
  id: string;
  eventId: string;
  orderId: string | null;
  issuerModule: string;
  kind: string;
}

export interface PlatformEventMap {
  'redeemable.redeemed': RedeemedPayload;
  'order.paid': { orderId: string; eventId: string };
  'participation.added': { participationId: string; eventId: string };
  'attendee.checked_in': { eventId: string };
}

type Handler<K extends PlatformEventName> = (payload: PlatformEventMap[K]) => void | Promise<void>;

/**
 * In-process event bus: the "events a module can listen to" part of the module
 * contract. A failing listener is logged and never breaks the core flow that
 * emitted the event (e.g. a scan must succeed even if a module errors).
 */
@Injectable()
export class PlatformEvents {
  private readonly log = new Logger(PlatformEvents.name);
  private readonly handlers = new Map<PlatformEventName, Handler<PlatformEventName>[]>();

  on<K extends PlatformEventName>(name: K, handler: Handler<K>): void {
    const list = this.handlers.get(name) ?? [];
    list.push(handler as Handler<PlatformEventName>);
    this.handlers.set(name, list);
  }

  emit<K extends PlatformEventName>(name: K, payload: PlatformEventMap[K]): void {
    for (const handler of this.handlers.get(name) ?? []) {
      Promise.resolve()
        .then(() => handler(payload))
        .catch((e) => this.log.error(`Listener for ${name} failed`, e));
    }
  }
}
