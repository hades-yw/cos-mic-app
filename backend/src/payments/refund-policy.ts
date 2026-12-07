export type RefundBlock = 'not_paid' | 'non_refundable' | 'past_cutoff' | 'already_used';

export interface RefundEligibility {
  allowed: boolean;
  /** Why not, when `allowed` is false. */
  reason?: RefundBlock;
  /** The last moment a buyer can ask, when the event is refundable. */
  until: Date | null;
}

interface PolicyEvent {
  refundable: boolean;
  refundCutoff: Date | null;
  dateStart: Date;
}

/**
 * Whether a buyer may refund their own order. Organizers can always refund from
 * the admin; this rule only governs self-service. With no cutoff set, a
 * refundable event refunds until it starts. Any used code blocks it, because the
 * buyer already got something.
 */
export function refundEligibility(
  order: { paymentStatus: string },
  event: PolicyEvent,
  codes: { status: string }[],
  now: Date = new Date(),
): RefundEligibility {
  const until = event.refundable ? (event.refundCutoff ?? event.dateStart) : null;
  if (order.paymentStatus !== 'paid') return { allowed: false, reason: 'not_paid', until };
  if (!event.refundable) return { allowed: false, reason: 'non_refundable', until };
  if (now >= until!) return { allowed: false, reason: 'past_cutoff', until };
  if (codes.some((c) => c.status === 'redeemed')) return { allowed: false, reason: 'already_used', until };
  return { allowed: true, until };
}
