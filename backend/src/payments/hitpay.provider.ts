import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  type CreatePaymentInput,
  type CurrencyCode,
  type PaymentProvider,
  type PaymentSession,
  RefundRejected,
  type WebhookResult,
} from './payment-provider.js';

export interface HitPayCredentials {
  apiKey: string;
  /** Webhook signing salt from the HitPay dashboard (per environment). */
  salt: string;
  sandbox?: boolean;
  /** Override for tests. */
  baseUrl?: string;
}

const toMajor = (minor: number) => (minor / 100).toFixed(2);
const toMinor = (major: string | number) => Math.round(Number(major) * 100);

export class HitPayProvider implements PaymentProvider {
  readonly key = 'hitpay';
  private readonly baseUrl: string;

  constructor(private readonly creds: HitPayCredentials) {
    this.baseUrl =
      creds.baseUrl ??
      (creds.sandbox ? 'https://api.sandbox.hit-pay.com' : 'https://api.hit-pay.com');
  }

  async createPayment(input: CreatePaymentInput): Promise<PaymentSession> {
    const body = new URLSearchParams({
      amount: toMajor(input.amount),
      currency: input.currency,
      email: input.buyerContact.includes('@') ? input.buyerContact : '',
      reference_number: input.orderId,
      redirect_url: input.returnUrl,
    });
    if (!body.get('email')) body.delete('email');
    for (const m of input.methods ?? []) body.append('payment_methods[]', m);

    const res = await fetch(`${this.baseUrl}/v1/payment-requests`, {
      method: 'POST',
      headers: {
        'X-BUSINESS-API-KEY': this.creds.apiKey,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
    });
    if (!res.ok) {
      throw new Error(`HitPay createPayment failed: ${res.status} ${await res.text()}`);
    }
    const json = (await res.json()) as { id: string; url: string };
    return { providerRef: json.id, checkoutUrl: json.url };
  }

  /**
   * HitPay signs the raw JSON body with HMAC-SHA256 using the account salt and
   * sends it in the Hitpay-Signature header.
   */
  parseWebhook(
    headers: Record<string, string | string[] | undefined>,
    rawBody: Buffer,
  ): WebhookResult {
    const sent = [headers['hitpay-signature']].flat()[0] ?? '';
    const expected = createHmac('sha256', this.creds.salt).update(rawBody).digest('hex');
    const a = Buffer.from(sent);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new Error('Invalid webhook signature');
    }

    const p = JSON.parse(rawBody.toString('utf8')) as {
      id: string;
      reference_number: string;
      status: string;
      amount: string | number;
      currency: string;
      payments?: { id: string; status?: string }[];
    };
    const paid = p.payments?.find((x) => !x.status || x.status === 'succeeded');
    return {
      orderId: p.reference_number,
      providerRef: p.id,
      paymentId: paid?.id ?? '',
      amount: toMinor(p.amount),
      currency: p.currency.toUpperCase(),
      status: p.status === 'completed' ? 'completed' : p.status === 'failed' ? 'failed' : 'other',
    };
  }

  async refund(paymentId: string, amount: number, _currency: CurrencyCode): Promise<void> {
    const res = await fetch(`${this.baseUrl}/v1/refund`, {
      method: 'POST',
      headers: {
        'X-BUSINESS-API-KEY': this.creds.apiKey,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ payment_id: paymentId, amount: toMajor(amount) }),
    });
    if (!res.ok) {
      const msg = `HitPay refund failed: ${res.status} ${await res.text()}`;
      // A 4xx is a clear refusal; a 5xx may or may not have gone through.
      throw res.status < 500 ? new RefundRejected(msg) : new Error(msg);
    }
  }
}
