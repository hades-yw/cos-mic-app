"use client";

import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState } from "react";
import { ApiError, type StampView, api } from "@/lib/api";
import { useT } from "@/lib/i18n";

const POLL_MS = 4000;

/** The attendee's card: progress, a QR for station staff to scan, and the prize. */
export function StampCard({
  eventId,
  token,
}: {
  eventId: string;
  token: string;
}) {
  const t = useT();
  const [card, setCard] = useState<StampView>();
  const [missing, setMissing] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api<StampView>(`/events/${eventId}/m/stamp-rally/cards/${token}`)
      .then((c) => {
        if (!cancelled) setCard(c);
      })
      .catch((e) => {
        if (cancelled || !(e instanceof ApiError)) return;
        if (e.status === 401) setSignedOut(true);
        else if ([400, 404, 409].includes(e.status)) setMissing(true);
      });
    return () => {
      cancelled = true;
    };
  }, [eventId, token, tick]);

  // Stamps are added by staff on another device, so keep checking until it's done.
  const finished = card?.completed && card.prize?.collected;
  useEffect(() => {
    if (finished) return;
    const t = setInterval(() => setTick((n) => n + 1), POLL_MS);
    return () => clearInterval(t);
  }, [finished]);

  if (signedOut) {
    return (
      <p>
        {t("stamps.signInDesc")}{" "}
        <a
          href={`/login?next=${encodeURIComponent(`/events/${eventId}/stamps/${token}`)}`}
          className="text-primary"
        >
          {t("cart.signIn")}
        </a>
      </p>
    );
  }
  if (missing) {
    return (
      <p>
        {t("stamps.missing")}{" "}
        <Link href={`/events/${eventId}`} className="text-primary">
          {t("stamps.backShort")}
        </Link>
      </p>
    );
  }
  if (!card)
    return (
      <p className="text-sm text-muted-foreground">{t("stamps.loadingCard")}</p>
    );

  return (
    <div>
      <h1 className="text-2xl font-bold">{t("rally.title")}</h1>
      <p className="mt-1 text-sm opacity-70">
        {card.completed
          ? t("stamps.done")
          : t(card.ordered ? "stamps.collectOrdered" : "stamps.collect", {
              n: card.required,
            })}
      </p>

      <div
        className="mt-4"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={card.required}
        aria-valuenow={card.count}
      >
        <div className="h-3 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-all"
            style={{
              width: `${Math.min(100, (card.count / card.required) * 100)}%`,
            }}
          />
        </div>
        <p className="mt-1 text-sm tabular-nums opacity-70">
          {t("stamps.progress", { count: card.count, required: card.required })}
        </p>
      </div>

      <ul className="mt-4 space-y-2">
        {card.stations.map((s, i) => (
          <li
            key={s.participationId}
            className="flex items-center gap-3 rounded-xl border bg-card text-card-foreground p-3"
          >
            <span
              aria-hidden
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                s.stamped ? "bg-primary text-white" : "bg-muted"
              }`}
            >
              {s.stamped ? "✓" : card.ordered ? i + 1 : ""}
            </span>
            <span className="min-w-0">
              <span className="block truncate font-medium">{s.name}</span>
              {s.booth && (
                <span className="block text-xs opacity-60">{s.booth}</span>
              )}
            </span>
            <span className="ml-auto text-xs opacity-60">
              {s.stamped ? t("stamps.stamped") : t("stamps.notYet")}
            </span>
          </li>
        ))}
      </ul>

      {card.prize ? (
        <section className="mt-6 flex flex-col items-center rounded-xl border-2 border-primary p-4">
          <p className="font-semibold">
            {t("stamps.prize", { name: card.prize.name })}
          </p>
          <div className="mt-3 rounded-lg bg-white p-3">
            <QRCodeSVG value={card.prize.qrValue} size={168} />
          </div>
          <p className="mt-2 text-sm opacity-70">
            {card.prize.collected
              ? t("stamps.collected")
              : t("stamps.showPrize")}
          </p>
        </section>
      ) : (
        <section className="mt-6 flex flex-col items-center rounded-xl border bg-card text-card-foreground p-4">
          <p className="text-sm font-medium">{t("stamps.yourCard")}</p>
          <div className="mt-3 rounded-lg bg-white p-3">
            <QRCodeSVG value={`stamp:${card.token}`} size={168} />
          </div>
          <p className="mt-2 text-xs opacity-60">{t("stamps.staffScan")}</p>
        </section>
      )}
      <p className="mt-6 text-center text-xs opacity-60">{t("stamps.keep")}</p>
    </div>
  );
}
