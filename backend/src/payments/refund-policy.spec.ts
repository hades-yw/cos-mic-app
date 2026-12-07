import { refundEligibility } from './refund-policy.js';

const start = new Date('2026-12-01T02:00:00Z');
const cutoff = new Date('2026-11-24T00:00:00Z');
const event = { refundable: true, refundCutoff: cutoff, dateStart: start };
const paid = { paymentStatus: 'paid' };
const valid = [{ status: 'valid' }];

describe('refundEligibility', () => {
  it('allows a paid order before the cutoff', () => {
    expect(refundEligibility(paid, event, valid, new Date('2026-11-20T00:00:00Z'))).toEqual({
      allowed: true,
      until: cutoff,
    });
  });

  it('blocks at and after the cutoff', () => {
    expect(refundEligibility(paid, event, valid, cutoff).reason).toBe('past_cutoff');
    expect(refundEligibility(paid, event, valid, new Date('2026-11-30T00:00:00Z')).reason).toBe('past_cutoff');
  });

  it('refunds until the event starts when no cutoff is set', () => {
    const open = { ...event, refundCutoff: null };
    expect(refundEligibility(paid, open, valid, new Date('2026-11-30T00:00:00Z')).allowed).toBe(true);
    expect(refundEligibility(paid, open, valid, start).reason).toBe('past_cutoff');
  });

  it('blocks non-refundable events', () => {
    const r = refundEligibility(paid, { ...event, refundable: false }, valid, new Date('2026-11-01T00:00:00Z'));
    expect(r).toEqual({ allowed: false, reason: 'non_refundable', until: null });
  });

  it('blocks once any code was used', () => {
    const codes = [{ status: 'valid' }, { status: 'redeemed' }];
    expect(refundEligibility(paid, event, codes, new Date('2026-11-20T00:00:00Z')).reason).toBe('already_used');
  });

  it('blocks orders that are not paid', () => {
    for (const s of ['pending', 'refunded', 'expired', 'refund_required']) {
      expect(refundEligibility({ paymentStatus: s }, event, valid, new Date('2026-11-20T00:00:00Z')).reason).toBe(
        'not_paid',
      );
    }
  });
});
