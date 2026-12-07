import { calculateOrderTotals, feePolicySchema } from './fee-policy.js';

describe('calculateOrderTotals', () => {
  it('absorb: buyer total equals subtotal', () => {
    const policy = feePolicySchema.parse({
      default: { ratePercent: 2.5, fixedAmount: 50 },
    });
    expect(calculateOrderTotals(10000, 'fpx', policy)).toEqual({
      subtotal: 10000,
      fee: 300,
      total: 10000,
    });
  });

  it('pass_through: fee is added to the total', () => {
    const policy = feePolicySchema.parse({
      mode: 'pass_through',
      default: { ratePercent: 2.5, fixedAmount: 50 },
    });
    expect(calculateOrderTotals(10000, 'fpx', policy).total).toBe(10300);
  });

  it('uses the per-method override and rounds the fee up', () => {
    const policy = feePolicySchema.parse({
      mode: 'pass_through',
      default: { ratePercent: 1 },
      perMethodOverrides: { card: { ratePercent: 3.3 } },
    });
    expect(calculateOrderTotals(999, 'card', policy).fee).toBe(33);
    expect(calculateOrderTotals(999, 'fpx', policy).fee).toBe(10);
  });
});
