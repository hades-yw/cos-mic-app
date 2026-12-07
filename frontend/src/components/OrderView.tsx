"use client";

import { QRCodeSVG } from "qrcode.react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ProductImage } from "@/components/ProductImage";
import { Button } from "@/components/ui/button";
import { ApiError, api, type EventModuleRow, type Order, type Redeemable } from "@/lib/api";
import { openStampCard } from "@/lib/stamps";
import { formatMoney } from "@/lib/format";
import { intlLocale, useLocale, useT, type MessageKey } from "@/lib/i18n";

const POLL_MS = 3000;

/** Kinds with their own label in the dictionary; anything else reads as a plain pickup. */
const CODE_KINDS = new Set(["entry_ticket", "merch_pickup", "meet_greet_pass", "stamp_prize"]);

export function OrderView({ id }: { id: string }) {
  const t = useT();
  const locale = useLocale();
  const [order, setOrder] = useState<Order>();
  const [notFound, setNotFound] = useState(false);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [error, setError] = useState<string>();
  const [paying, setPaying] = useState(false);
  const [refunding, setRefunding] = useState(false);
  const [confirmRefund, setConfirmRefund] = useState(false);
  const [confirmErase, setConfirmErase] = useState(false);
  const [erasing, setErasing] = useState(false);
  const [eraseError, setEraseError] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  // Bumped by the poll timer to re-fetch the order.
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api<Order>(`/orders/${id}`)
      .then((o) => {
        if (!cancelled) setOrder(o);
      })
      .catch((e) => {
        if (!cancelled && e instanceof ApiError && e.status === 401) setNeedsSignIn(true);
        else if (!cancelled && e instanceof ApiError && (e.status === 404 || e.status === 400)) {
          setNotFound(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [id, tick]);

  // The payment webhook can land after the buyer returns, so keep checking.
  const pending = order?.paymentStatus === "pending";
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => {
      setTick((n) => n + 1);
      setNow(Date.now());
    }, POLL_MS);
    return () => clearInterval(t);
  }, [pending]);

  async function requestRefund() {
    setError(undefined);
    setRefunding(true);
    try {
      await api(`/orders/${id}/refund-request`, { method: "POST" });
      setTick((n) => n + 1);
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 409
          ? t("refund.err409")
          : e instanceof ApiError && e.status === 429
            ? t("error.tooMany")
            : t("refund.err"),
      );
    }
    setRefunding(false);
  }

  async function eraseContact() {
    setEraseError(false);
    setErasing(true);
    try {
      await api(`/orders/${id}/erase-contact`, { method: "POST" });
      setConfirmErase(false);
      setTick((n) => n + 1);
    } catch {
      setEraseError(true);
    }
    setErasing(false);
  }

  async function pay() {
    setError(undefined);
    setPaying(true);
    try {
      const { checkoutUrl } = await api<{ checkoutUrl: string }>(`/orders/${id}/checkout`, {
        method: "POST",
        body: JSON.stringify({ returnUrl: `${window.location.origin}/orders/${id}` }),
      });
      window.location.href = checkoutUrl;
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 409
          ? t("order.errPay409")
          : e instanceof ApiError && e.status === 429
            ? t("error.tooMany")
            : t("order.errPay"),
      );
      setPaying(false);
    }
  }

  if (needsSignIn) {
    return (
      <div className="space-y-3 text-sm">
        <p>{t("orders.signInNeeded")}</p>
        <a
          href={`/login?next=${encodeURIComponent(`/orders/${id}`)}`}
          className="inline-block font-medium text-primary underline"
        >
          {t("nav.signIn")}
        </a>
      </div>
    );
  }
  if (notFound) return <p>{t("order.notFound")}</p>;
  if (!order) return <p className="text-sm text-muted-foreground">{t("order.loading")}</p>;

  const money = (n: number) => formatMoney(n, order.currency);
  const secondsLeft = Math.max(0, Math.floor((new Date(order.expiresAt).getTime() - now) / 1000));
  const expiredNow = pending && secondsLeft === 0;

  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight">{order.eventName}</h1>
      <StatusBanner status={order.paymentStatus} expiredNow={expiredNow} />
      {order.paymentStatus === "paid" && order.refundedAmount > 0 && (
        <p className="mt-2 rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400">
          {t("order.partlyRefunded", { amount: money(order.refundedAmount) })}
        </p>
      )}

      <section className="mt-6 rounded-xl border bg-card text-card-foreground p-4">
        <ul className="space-y-2 text-sm">
          {order.items.map((i) => (
            <li key={i.listingId} className="flex items-center justify-between gap-3">
              <ProductImage src={i.photo} className="size-12" />
              <span className="min-w-0 flex-1">
                {i.qty} × {i.name}
              </span>
              <span className="tabular-nums">{money(i.qty * i.unitPrice)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-3 space-y-1 border-t pt-3 text-sm">
          <Row label={t("order.subtotal")} value={money(order.subtotal)} />
          {order.total > order.subtotal && <Row label={t("order.fee")} value={money(order.total - order.subtotal)} />}
          <Row label={t("order.total")} value={money(order.total)} bold />
        </div>
      </section>

      {pending && !expiredNow && (
        <div className="mt-6">
          {error && (
            <p role="alert" className="mb-3 text-sm text-destructive">
              {error}
            </p>
          )}
          <Button size="lg" className="h-10 w-full text-base" onClick={pay} disabled={paying}>
            {paying ? t("order.opening") : t("order.pay", { amount: money(order.total) })}
          </Button>
          <p className="mt-2 text-center text-xs opacity-60">
            {t("order.held", { time: `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}` })}
          </p>
        </div>
      )}

      {order.paymentStatus === "paid" && <Codes codes={order.redeemables} />}
      {order.paymentStatus === "paid" && <RallyJoin eventId={order.eventId} orderId={order.id} />}

      {order.paymentStatus === "paid" && (
        <section className="mt-8 border-t pt-4 text-sm">
          {order.refund.allowed ? (
            <>
              <p className="text-muted-foreground">
                {t("refund.until", {
                  date: order.refund.until
                    ? new Date(order.refund.until).toLocaleDateString(intlLocale(locale), {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })
                    : t("refund.untilStart"),
                })}
              </p>
              {error && (
                <p role="alert" className="mt-2 text-destructive">
                  {error}
                </p>
              )}
              {confirmRefund ? (
                <div className="mt-3 flex items-center gap-2">
                  <Button variant="destructive" onClick={requestRefund} disabled={refunding}>
                    {refunding ? t("refund.refunding") : t("refund.confirm")}
                  </Button>
                  <Button variant="outline" onClick={() => setConfirmRefund(false)} disabled={refunding}>
                    {t("refund.keep")}
                  </Button>
                </div>
              ) : (
                <Button variant="outline" className="mt-3" onClick={() => setConfirmRefund(true)}>
                  {t("refund.request")}
                </Button>
              )}
            </>
          ) : (
            <p className="text-muted-foreground">
              {t(`refund.${order.refund.reason ?? "non_refundable"}` as MessageKey)}
            </p>
          )}
        </section>
      )}

      {!pending && (
        <section className="mt-6 border-t pt-4 text-sm text-muted-foreground">
          {order.contactErasedAt ? (
            <p>{t("privacy.done")}</p>
          ) : (
            <>
              <p>{t("privacy.help")}</p>
              {eraseError && (
                <p role="alert" className="mt-2 text-destructive">
                  {t("privacy.err")}
                </p>
              )}
              {confirmErase ? (
                <div className="mt-3 flex items-center gap-2">
                  <Button variant="destructive" onClick={eraseContact} disabled={erasing}>
                    {erasing ? t("privacy.erasing") : t("privacy.confirm")}
                  </Button>
                  <Button variant="outline" onClick={() => setConfirmErase(false)} disabled={erasing}>
                    {t("refund.keep")}
                  </Button>
                </div>
              ) : (
                <Button variant="outline" className="mt-3" onClick={() => setConfirmErase(true)}>
                  {t("privacy.erase")}
                </Button>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}

function StatusBanner({ status, expiredNow }: { status: Order["paymentStatus"]; expiredNow: boolean }) {
  const t = useT();
  const text = t(`order.status.${expiredNow ? "expired" : status}` as MessageKey);
  const tone =
    status === "paid"
      ? "bg-green-500/10 text-green-700 dark:text-green-400"
      : status === "pending" && !expiredNow
        ? "bg-primary/10"
        : "bg-amber-500/10 text-amber-700 dark:text-amber-400";
  return <p className={`mt-3 rounded-lg px-3 py-2 text-sm ${tone}`}>{text}</p>;
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between ${bold ? "font-semibold" : "opacity-80"}`}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

function Codes({ codes }: { codes: Redeemable[] }) {
  const t = useT();
  if (codes.length === 0) return null;
  return (
    <section className="mt-8">
      <h2 className="text-lg font-semibold">{t("codes.title")}</h2>
      <p className="mt-1 text-sm opacity-70">{t("codes.help")}</p>
      <ul className="mt-4 grid gap-4 sm:grid-cols-2">
        {codes.map((c) => (
          <li key={c.id} className="flex flex-col items-center rounded-xl border bg-card text-card-foreground p-4">
            <ProductImage src={c.payload.photo} className="mb-3 size-24" />
            <div className="rounded-lg bg-white p-3">
              <QRCodeSVG value={c.qrValue} size={168} />
            </div>
            <p className="mt-3 font-medium">
              {c.payload.name}
              {c.kind === "merch_pickup" && c.payload.qty && c.payload.qty > 1 ? ` × ${c.payload.qty}` : ""}
            </p>
            <p className="text-xs opacity-60">
              {CODE_KINDS.has(c.kind) ? t(`codes.${c.kind}` as MessageKey) : t("codes.pickup")}
              {c.status === "redeemed" && ` · ${t("codes.used")}`}
              {c.status === "void" && ` · ${t("codes.void")}`}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Offered on a paid order when the event runs a stamp rally. */
function RallyJoin({ eventId, orderId }: { eventId: string; orderId: string }) {
  const t = useT();
  const router = useRouter();
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    api<EventModuleRow[]>(`/events/${eventId}/modules`)
      .then((rows) => {
        if (!cancelled) setEnabled(rows.some((r) => r.moduleKey === "stamp-rally" && r.enabled));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [eventId]);

  if (!enabled) return null;

  async function join() {
    setError(undefined);
    setBusy(true);
    try {
      const token = await openStampCard(eventId, orderId);
      router.push(`/events/${eventId}/stamps/${token}`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("rally.err"));
      setBusy(false);
    }
  }

  return (
    <section className="mt-8 rounded-xl border border-primary/40 bg-primary/5 p-4">
      <h2 className="font-semibold">{t("rally.title")}</h2>
      <p className="mt-1 text-sm opacity-70">{t("rally.blurb")}</p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <Button className="mt-3 w-full" size="lg" onClick={join} disabled={busy}>
        {busy ? t("rally.opening") : t("rally.join")}
      </Button>
    </section>
  );
}
