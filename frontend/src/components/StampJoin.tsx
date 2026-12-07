"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { ApiError, type EventModuleRow, api } from "@/lib/api";
import { type Me, useApi } from "@/lib/session";
import { useT } from "@/lib/i18n";
import { openStampCard } from "@/lib/stamps";

/** Entry point from the event page: reuse this device's card, or start one. */
export function StampJoin({ eventId }: { eventId: string }) {
  const t = useT();
  const router = useRouter();
  const { data: me } = useApi<Me>("/me");
  const [rows, setRows] = useState<EventModuleRow[]>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api<EventModuleRow[]>(`/events/${eventId}/modules`).then((r) => {
      if (!cancelled) setRows(r);
    });
    return () => {
      cancelled = true;
    };
  }, [eventId]);

  async function start() {
    setError(undefined);
    setBusy(true);
    try {
      const token = await openStampCard(eventId);
      router.push(`/events/${eventId}/stamps/${token}`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("stamps.startErr"));
      setBusy(false);
    }
  }

  if (!rows || !me)
    return (
      <p className="text-sm text-muted-foreground">{t("stamps.loading")}</p>
    );
  const rally = rows.find((r) => r.moduleKey === "stamp-rally" && r.enabled);
  if (!rally) return <p>{t("stamps.none")}</p>;

  return (
    <div>
      <h1 className="text-2xl font-bold">{t("rally.title")}</h1>
      {rally.config?.cardScope === "order" ? (
        <p className="mt-3">
          {t("stamps.forTicketHolders", { button: t("rally.join") })}
        </p>
      ) : (
        <>
          <p className="mt-3">{t("stamps.visit")}</p>
          {!me.user ? (
            <div className="mt-4 grid gap-3">
              <p className="text-sm text-muted-foreground">
                {t("stamps.signInDesc")}
              </p>
              <div className="flex flex-wrap gap-2">
                <a
                  href={`/login?next=${encodeURIComponent(`/events/${eventId}/stamps`)}`}
                  className={buttonVariants({ size: "lg" })}
                >
                  {t("cart.signIn")}
                </a>
                <a
                  href={`/signup?next=${encodeURIComponent(`/events/${eventId}/stamps`)}`}
                  className={buttonVariants({ size: "lg", variant: "outline" })}
                >
                  {t("cart.createAccount")}
                </a>
              </div>
            </div>
          ) : (
            <>
              {error && (
                <p role="alert" className="mt-3 text-sm text-destructive">
                  {error}
                </p>
              )}
              <Button
                size="lg"
                className="mt-4 h-10 w-full text-base"
                onClick={start}
                disabled={busy}
              >
                {busy ? t("stamps.starting") : t("stamps.start")}
              </Button>
            </>
          )}
        </>
      )}
      <p className="mt-6">
        <Link
          href={`/events/${eventId}`}
          className="text-sm text-primary hover:underline"
        >
          {t("stamps.back")}
        </Link>
      </p>
    </div>
  );
}
