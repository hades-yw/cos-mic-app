/** Money is always integer minor units (e.g. cents / sen). */
export type CurrencyCode = 'MYR' | 'SGD' | 'CNY';

export interface CreatePaymentInput {
  /** Our order id, echoed back by the provider's webhook. */
  orderId: string;
  amount: number;
  currency: CurrencyCode;
  buyerContact: string;
  /** Restrict checkout to these provider method codes; omit to allow all. */
  methods?: string[];
  returnUrl: string;
}

export interface PaymentSession {
  /** Provider's payment request id. */
  providerRef: string;
  checkoutUrl: string;
}

export interface WebhookResult {
  orderId: string;
  /** Provider's payment request id (matches PaymentSession.providerRef). */
  providerRef: string;
  paymentId: string;
  amount: number;
  currency: string;
  status: 'completed' | 'failed' | 'other';
}

/**
 * Checkout is built against this interface so providers are swappable. An
 * instance is bound to one organizer's credentials.
 */
export interface PaymentProvider {
  readonly key: string;
  createPayment(input: CreatePaymentInput): Promise<PaymentSession>;
  /** Verifies the signature and parses the body. Throws if the signature is bad. */
  parseWebhook(headers: Record<string, string | string[] | undefined>, rawBody: Buffer): WebhookResult;
  refund(paymentId: string, amount: number, currency: CurrencyCode): Promise<void>;
}

/**
 * The provider answered and refused the refund, so no money moved. Any other
 * error from `refund` (timeout, dropped connection, 5xx) leaves the outcome unknown.
 */
export class RefundRejected extends Error {}
