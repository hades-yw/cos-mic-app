import { createHmac } from 'node:crypto';
import { HitPayProvider } from './hitpay.provider.js';

const creds = { apiKey: 'key', salt: 'salt', sandbox: true };
const sign = (body: string, salt = 'salt') =>
  createHmac('sha256', salt).update(body).digest('hex');

describe('HitPayProvider.parseWebhook', () => {
  const body = JSON.stringify({
    id: 'req-1',
    reference_number: 'order-1',
    status: 'completed',
    amount: '30.00',
    currency: 'myr',
    payments: [{ id: 'pay-1', status: 'succeeded' }],
  });

  it('accepts a correctly signed body and converts amounts to minor units', () => {
    const result = new HitPayProvider(creds).parseWebhook(
      { 'hitpay-signature': sign(body) },
      Buffer.from(body),
    );
    expect(result).toEqual({
      orderId: 'order-1',
      providerRef: 'req-1',
      paymentId: 'pay-1',
      amount: 3000,
      currency: 'MYR',
      status: 'completed',
    });
  });

  it('rejects a wrong signature, a wrong salt and a tampered body', () => {
    const p = new HitPayProvider(creds);
    expect(() => p.parseWebhook({ 'hitpay-signature': 'nope' }, Buffer.from(body))).toThrow();
    expect(() =>
      p.parseWebhook({ 'hitpay-signature': sign(body, 'other') }, Buffer.from(body)),
    ).toThrow();
    const tampered = body.replace('30.00', '0.01');
    expect(() =>
      p.parseWebhook({ 'hitpay-signature': sign(body) }, Buffer.from(tampered)),
    ).toThrow();
    expect(() => p.parseWebhook({}, Buffer.from(body))).toThrow();
  });
});

describe('HitPayProvider.createPayment', () => {
  afterEach(() => vi.restoreAllMocks());

  it('posts a form-encoded payment request with the API key', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify({ id: 'req-9', url: 'https://pay/req-9' }), { status: 201 }),
      );
    const session = await new HitPayProvider(creds).createPayment({
      orderId: 'order-1',
      amount: 12345,
      currency: 'SGD',
      buyerContact: 'a@x.com',
      returnUrl: 'http://localhost:3001/done',
    });
    expect(session).toEqual({ providerRef: 'req-9', checkoutUrl: 'https://pay/req-9' });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.sandbox.hit-pay.com/v1/payment-requests');
    expect((init!.headers as Record<string, string>)['X-BUSINESS-API-KEY']).toBe('key');
    const form = new URLSearchParams(init!.body as URLSearchParams);
    expect(form.get('amount')).toBe('123.45');
    expect(form.get('currency')).toBe('SGD');
    expect(form.get('reference_number')).toBe('order-1');
  });

  it('throws on a provider error', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('bad', { status: 422 }));
    await expect(
      new HitPayProvider(creds).createPayment({
        orderId: 'o',
        amount: 100,
        currency: 'MYR',
        buyerContact: '0123456789',
        returnUrl: 'http://x',
      }),
    ).rejects.toThrow(/422/);
  });
});
