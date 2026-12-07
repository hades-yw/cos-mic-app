const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';

export type Currency = 'MYR' | 'SGD' | 'CNY';

export interface EventSummary {
  id: string;
  name: string;
  dateStart: string;
  dateEnd: string;
  venue: string | null;
  currency: Currency;
  status: 'draft' | 'published' | 'live' | 'closed' | 'cancelled';
  /** 'store' = a standing merch shop, not a dated event. */
  kind?: 'event' | 'store';
  /** Admin list only: orders paid after the stock sold out. */
  needsRefund?: number;
}

export interface Listing {
  id: string;
  /** Time-bound items (meet & greet slots). */
  startsAt?: string | null;
  endsAt?: string | null;
  type: 'merch' | 'ticket' | 'meet_greet';
  name: string;
  description: string | null;
  photo: string | null;
  price: number;
  stockQty: number;
}

export interface Store {
  store: EventSummary;
  listings: Listing[];
}

export interface OrderItem {
  listingId: string;
  name: string;
  type: 'merch' | 'ticket' | 'meet_greet';
  qty: number;
  unitPrice: number;
  photo?: string | null;
}

export interface Redeemable {
  id: string;
  kind: string;
  qrValue: string;
  status: 'valid' | 'redeemed' | 'void';
  payload: { name?: string; qty?: number; photo?: string | null };
}

export interface Order {
  id: string;
  eventId: string;
  eventName: string;
  currency: Currency;
  items: OrderItem[];
  subtotal: number;
  fee: number;
  total: number;
  paymentStatus:
    | 'pending'
    | 'paid'
    | 'failed'
    | 'refunded'
    | 'expired'
    | 'refund_required'
    | 'refunding';
  expiresAt: string;
  contactErasedAt: string | null;
  refundedAmount: number;
  redeemables: Redeemable[];
  refund: {
    allowed: boolean;
    reason?: 'not_paid' | 'non_refundable' | 'past_cutoff' | 'already_used';
    until: string | null;
  };
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** The raw error body, for callers that need to point at a field. */
    public body?: unknown,
  ) {
    super(message);
  }
}

/** Turns the API's error body (a string, or a list of zod issues) into one line. */
function describe(body: unknown, fallback: string): string {
  const m = (body as { message?: unknown } | null)?.message;
  if (typeof m === "string") return m;
  if (Array.isArray(m)) {
    return m
      .map((i: { path?: unknown[]; message?: string }) =>
        [i.path?.join("."), i.message].filter(Boolean).join(": "),
      )
      .join("; ");
  }
  return fallback;
}

/** Cookies ride along so signed-in staff are recognised; public calls ignore them. */
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    credentials: "include",
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!res.ok) {
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {}
    throw new ApiError(res.status, describe(body, res.statusText), body);
  }
  return res.json() as Promise<T>;
}

export const API_BASE = API_URL;

/** Full event row as admins see it. */
export interface EventFull extends EventSummary {
  organizerId: string;
  feePolicy: {
    mode: "absorb" | "pass_through";
    default: { ratePercent: number; fixedAmount: number };
  };
  refundable: boolean;
  refundCutoff: string | null;
  crowdLevel: "normal" | "large" | "massive";
  maxOpenOrders: number;
}

export interface BlockedRequests {
  total: number;
  tiers: { tier: string; blocked: number; clients: number }[];
  hours: { hour: string; blocked: number }[];
}

export interface EventSummaryStats {
  listings: {
    id: string;
    type: "merch" | "ticket" | "meet_greet";
    name: string;
    price: number;
    stockQty: number;
    sold: number;
    redeemed: number;
  }[];
  orders: Record<string, { count: number; total: number }>;
}

export interface AdminOrder {
  id: string;
  buyerContact: string;
  total: number;
  paymentStatus: Order["paymentStatus"];
  /** Minor units already returned (a cancelled item in a mixed order). */
  refundedAmount: number;
  createdAt: string;
}

export interface StampView {
  token: string;
  required: number;
  ordered: boolean;
  count: number;
  completed: boolean;
  stations: { participationId: string; name: string; booth: string | null; stamped: boolean }[];
  prize: { qrValue: string; name: string; collected: boolean } | null;
}

export interface EventModuleRow {
  moduleKey: string;
  enabled: boolean;
  config: { cardScope?: "attendee" | "order" } | null;
}
