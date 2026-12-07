"use client";

import { MinusIcon, PlusIcon } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ApiError, api, type Currency, type Listing, type Order } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { useApi, type Me } from "@/lib/session";
import { useT, type MessageKey } from "@/lib/i18n";
import { ProductImage } from "./ProductImage";
import { Field } from "./staff/parts";

const MAX_PER_LINE = 10;

/**
 * Fees are keyed by these values in the event's fee policy. The buyer picks the
 * actual bank or wallet on the payment page.
 */
const PAYMENT_KINDS: { value: string; label: MessageKey }[] = [
  { value: "online", label: "cart.payOnline" },
  { value: "card", label: "cart.payCard" },
];

const SECTIONS: { type: Listing["type"]; title: MessageKey }[] = [
  { type: "ticket", title: "cart.tickets" },
  { type: "meet_greet", title: "cart.meetGreets" },
  { type: "merch", title: "cart.merch" },
];

export function Cart({ eventId, currency, listings }: { eventId: string; currency: Currency; listings: Listing[] }) {
  const t = useT();
  const router = useRouter();
  const path = usePathname();
  const [qty, setQty] = useState<Record<string, number>>({});
  const { data: me } = useApi<Me>("/me");
  const [method, setMethod] = useState(PAYMENT_KINDS[0].value);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const lines = listings.filter((l) => (qty[l.id] ?? 0) > 0);
  // One person can't be in two places: flag chosen time slots that clash.
  const timed = lines
    .filter((l) => l.startsAt && l.endsAt)
    .sort((a, b) => new Date(a.startsAt!).getTime() - new Date(b.startsAt!).getTime());
  let clash: [Listing, Listing] | undefined;
  for (let i = 1; i < timed.length && !clash; i++) {
    const prev = timed.slice(0, i).reduce((m, x) => (x.endsAt! > m.endsAt! ? x : m));
    if (new Date(timed[i].startsAt!) < new Date(prev.endsAt!)) clash = [prev, timed[i]];
  }
  const subtotal = lines.reduce((sum, l) => sum + l.price * qty[l.id], 0);

  function change(l: Listing, delta: number) {
    const max = Math.min(MAX_PER_LINE, l.stockQty);
    setQty((q) => ({ ...q, [l.id]: Math.max(0, Math.min(max, (q[l.id] ?? 0) + delta)) }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    setBusy(true);
    try {
      const order = await api<Order>(`/events/${eventId}/orders`, {
        method: "POST",
        body: JSON.stringify({
          paymentMethod: method,
          items: lines.map((l) => ({ listingId: l.id, qty: qty[l.id] })),
        }),
      });
      router.push(`/orders/${order.id}`);
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 409
          ? t("cart.errSoldOut")
          : err instanceof ApiError && err.status === 429
            ? t("cart.errTooMany")
            : t("cart.errGeneric"),
      );
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className={`mt-6 space-y-6 ${lines.length > 0 ? "pb-20 md:pb-0" : ""}`}>
      {SECTIONS.map(({ type, title }) => {
        const items = listings.filter((l) => l.type === type);
        if (items.length === 0) return null;
        return (
          <section key={type}>
            <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t(title)}</h2>
            <ul className="mt-2 space-y-2">
              {items.map((l) => {
                const soldOut = l.stockQty <= 0;
                const n = qty[l.id] ?? 0;
                return (
                  <li key={l.id}>
                    <Card size="sm">
                      <CardContent className="flex items-center justify-between gap-3">
                        <ProductImage src={l.photo} className="size-20" />
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold">{l.name}</p>
                          {l.description && <p className="mt-0.5 text-sm text-muted-foreground">{l.description}</p>}
                          <p className="mt-1 flex items-center gap-2 text-sm">
                            {l.price === 0 ? t("cart.free") : formatMoney(l.price, currency)}
                            {soldOut ? (
                              <Badge variant="destructive">{t("cart.soldOut")}</Badge>
                            ) : l.stockQty <= 5 ? (
                              <Badge variant="secondary">{t("cart.left", { n: l.stockQty })}</Badge>
                            ) : null}
                          </p>
                        </div>
                        {!soldOut && (
                          <div className="flex shrink-0 items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              onClick={() => change(l, -1)}
                              disabled={n === 0}
                              aria-label={t("cart.remove", { name: l.name })}
                            >
                              <MinusIcon />
                            </Button>
                            <span className="w-5 text-center tabular-nums">{n}</span>
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              onClick={() => change(l, 1)}
                              disabled={n >= Math.min(MAX_PER_LINE, l.stockQty)}
                              aria-label={t("cart.add", { name: l.name })}
                            >
                              <PlusIcon />
                            </Button>
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {lines.length > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 border-t bg-background/95 px-4 py-2 backdrop-blur md:hidden">
          <div className="mx-auto flex max-w-3xl items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs text-muted-foreground">{t("cart.inCart", { n: lines.reduce((s, l) => s + qty[l.id], 0) })}</p>
              <p className="font-semibold">{formatMoney(subtotal, currency)}</p>
            </div>
            <a href="#checkout" className={buttonVariants({ size: "lg" })}>
              {t("cart.checkout")}
            </a>
          </div>
        </div>
      )}

      {lines.length > 0 && me && !me.user && (
        <Card id="checkout" className="scroll-mt-16">
          <CardContent className="grid gap-3">
            <p className="font-semibold">{t("cart.signInToBuy")}</p>
            <p className="text-sm text-muted-foreground">{t("cart.signInDesc")}</p>
            <div className="flex flex-wrap gap-2">
              <a href={`/login?next=${encodeURIComponent(path)}`} className={buttonVariants({ size: "lg" })}>
                {t("cart.signIn")}
              </a>
              <a
                href={`/signup?next=${encodeURIComponent(path)}`}
                className={buttonVariants({ size: "lg", variant: "outline" })}
              >
                {t("cart.createAccount")}
              </a>
            </div>
          </CardContent>
        </Card>
      )}

      {lines.length > 0 && me?.user && (
        <Card id="checkout" className="scroll-mt-16">
          <CardContent className="grid gap-4">
            <p className="text-sm text-muted-foreground">{t("cart.sendTo", { email: me.user.email })}</p>
            <Field label={t("cart.payWith")}>
              <NativeSelect className="w-full" value={method} onChange={(e) => setMethod(e.target.value)}>
                {PAYMENT_KINDS.map((k) => (
                  <NativeSelectOption key={k.value} value={k.value}>
                    {t(k.label)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">{t("cart.subtotal")}</span>
              <span className="font-semibold">{formatMoney(subtotal, currency)}</span>
            </div>
            {clash && (
              <p role="alert" className="text-sm text-destructive">
                {t("cart.overlap", { a: clash[0].name, b: clash[1].name })}
              </p>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" size="lg" className="h-10 w-full text-base" disabled={busy || !!clash}>
              {busy ? t("cart.reserving") : t("cart.continue")}
            </Button>
            <p className="text-center text-xs text-muted-foreground">{t("cart.held")}</p>
            <p className="text-center text-xs text-muted-foreground">{t("cart.privacy")}</p>
          </CardContent>
        </Card>
      )}
    </form>
  );
}
