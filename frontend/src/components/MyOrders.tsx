"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { Currency, OrderItem } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { intlLocale, useLocale, useT, type MessageKey } from "@/lib/i18n";
import { type Me, useApi } from "@/lib/session";

interface OrderRow {
  id: string;
  eventName: string;
  currency: Currency;
  total: number;
  paymentStatus: "pending" | "paid" | "failed" | "refunded" | "expired" | "refund_required" | "refunding";
  items: OrderItem[];
  createdAt: string;
}

const TONE: Record<OrderRow["paymentStatus"], "default" | "secondary" | "destructive" | "outline"> = {
  paid: "default",
  pending: "secondary",
  refunded: "outline",
  expired: "outline",
  failed: "destructive",
  refund_required: "destructive",
  refunding: "secondary",
};

/** Everything this account has bought, newest first. */
export function MyOrders() {
  const t = useT();
  const locale = useLocale();
  const { data: me } = useApi<Me>("/me");
  const { data: orders } = useApi<OrderRow[]>(me?.user ? "/me/orders" : null);

  if (!me) return <Skeleton className="mt-4 h-24 w-full" />;
  if (!me.user) {
    return (
      <p className="mt-4 text-sm">
        <a href={`/login?next=${encodeURIComponent("/orders")}`} className="text-primary underline">
          {t("nav.signIn")}
        </a>
      </p>
    );
  }
  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight">{t("orders.title")}</h1>
      {!orders ? (
        <p className="mt-4 text-sm text-muted-foreground">{t("orders.loading")}</p>
      ) : orders.length === 0 ? (
        <div className="mt-4 text-sm text-muted-foreground">
          <p>{t("orders.empty")}</p>
          <Link href="/" className="mt-2 inline-block text-primary hover:underline">
            {t("orders.browse")}
          </Link>
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {orders.map((o) => (
            <li key={o.id}>
              <Link href={`/orders/${o.id}`} className="block">
                <Card className="transition hover:ring-primary/60">
                  <CardContent className="grid gap-1">
                    <div className="flex items-start justify-between gap-3">
                      <p className="font-semibold">{o.eventName}</p>
                      <Badge variant={TONE[o.paymentStatus]}>
                        {t(`orders.status.${o.paymentStatus}` as MessageKey)}
                      </Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {o.items.map((i) => `${i.qty} × ${i.name}`).join(", ")}
                    </p>
                    <p className="flex justify-between text-sm text-muted-foreground">
                      <span>
                        {new Date(o.createdAt).toLocaleDateString(intlLocale(locale), {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </span>
                      <span className="tabular-nums">{formatMoney(o.total, o.currency)}</span>
                    </p>
                  </CardContent>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
