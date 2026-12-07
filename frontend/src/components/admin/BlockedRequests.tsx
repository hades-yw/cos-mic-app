"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { BlockedRequests as Blocked } from "@/lib/api";
import { useApi } from "@/lib/session";

const TIER_LABEL: Record<string, string> = {
  order: "Placing orders",
  buyer: "Paying, refunding or opening an order",
  public: "Browsing the event",
  staff: "Staff and scanner calls",
  open_orders: "Too many unpaid orders",
};

/** Many different people blocked means the limits are too tight for the crowd. One client means abuse. */
const MANY_CLIENTS = 5;

/** What the rate limiter turned away in the last 24 hours, and what it probably means. */
export function BlockedRequests({ eventId, crowdLevel }: { eventId: string; crowdLevel: string }) {
  const { data } = useApi<Blocked>(`/events/${eventId}/blocked`);
  if (!data) return <Skeleton className="h-24 w-full" />;

  const crowded = data.tiers.filter((t) => t.clients >= MANY_CLIENTS);
  const peak = Math.max(1, ...data.hours.map((h) => h.blocked));
  return (
    <Card>
      <CardHeader>
        <CardTitle>Blocked requests</CardTitle>
        <CardDescription>
          Requests turned away in the last 24 hours to protect the site. Nothing here identifies anyone.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {data.total === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing was blocked. The limits are not getting in anyone&apos;s way.
          </p>
        ) : (
          <>
            <p className="text-2xl font-semibold tabular-nums">{data.total}</p>
            <ul className="divide-y rounded-lg border text-sm">
              {data.tiers.map((t) => (
                <li key={t.tier} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span>{TIER_LABEL[t.tier] ?? t.tier}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {t.blocked} blocked · {t.clients} {t.clients === 1 ? "client" : "clients"}
                  </span>
                </li>
              ))}
            </ul>
            {data.hours.length > 1 && (
              <div className="flex h-10 items-end gap-1" aria-label="Blocked requests per hour">
                {data.hours.map((h) => (
                  <div
                    key={h.hour}
                    title={`${new Date(h.hour).toLocaleTimeString("en-MY", { hour: "numeric" })}: ${h.blocked}`}
                    className="w-3 rounded-sm bg-primary/60"
                    style={{ height: `${Math.max(8, (h.blocked / peak) * 100)}%` }}
                  />
                ))}
              </div>
            )}
            {crowded.length > 0 ? (
              <p role="status" className="rounded-lg bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-400">
                Many different people were blocked (
                {crowded
                  .map((t) => TIER_LABEL[t.tier] ?? t.tier)
                  .join(", ")
                  .toLowerCase()}
                ).
                {crowded.some((t) => t.tier === "open_orders")
                  ? " Consider raising “Unpaid orders per buyer”."
                  : crowdLevel === "massive"
                    ? " The crowd setting is already at its highest, so ask for the platform limits to be raised."
                    : " Raise “Expected crowd on one network” above."}
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">
                Only a few clients were blocked, which usually means one person or script retrying too fast. No change
                needed.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
