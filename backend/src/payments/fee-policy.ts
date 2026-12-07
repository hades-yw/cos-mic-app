import { z } from 'zod';

const feeRuleSchema = z.object({
  ratePercent: z.number().min(0).default(0),
  /** Minor units. */
  fixedAmount: z.number().int().min(0).default(0),
});

/** Configured per event (Event.fee_policy). */
export const feePolicySchema = z.object({
  /** absorb: organizer pays, price unchanged. pass_through: buyer pays the fee. */
  mode: z.enum(['absorb', 'pass_through']).default('absorb'),
  default: feeRuleSchema.default({ ratePercent: 0, fixedAmount: 0 }),
  perMethodOverrides: z.record(z.string(), feeRuleSchema).default({}),
  /** Shown as a service-fee line or folded into the displayed price. */
  display: z.enum(['line_item', 'included']).default('line_item'),
});

export type FeePolicy = z.infer<typeof feePolicySchema>;

export interface OrderTotals {
  subtotal: number;
  fee: number;
  total: number;
}

/**
 * Calculated once at order creation and stored on the Order so refunds and
 * reports reconcile. Fee rounds up to the nearest minor unit.
 */
export function calculateOrderTotals(
  subtotal: number,
  paymentMethod: string,
  policy: FeePolicy,
): OrderTotals {
  const rule = policy.perMethodOverrides[paymentMethod] ?? policy.default;
  const fee = Math.ceil((subtotal * rule.ratePercent) / 100) + rule.fixedAmount;
  return {
    subtotal,
    fee,
    total: policy.mode === 'pass_through' ? subtotal + fee : subtotal,
  };
}
