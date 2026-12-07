"use client";

import { RefreshCwIcon, TriangleAlertIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Currency, EventSummaryStats } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { useApi } from "@/lib/session";

export function SalesPanel({ eventId, currency }: { eventId: string; currency: Currency }) {
  const { data, reload } = useApi<EventSummaryStats>(`/events/${eventId}/summary`);
  const paid = data?.orders.paid;
  const needsRefund = data?.orders.refund_required?.count ?? 0;

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button variant="outline" size="sm" onClick={reload}>
          <RefreshCwIcon data-icon="inline-start" /> Refresh
        </Button>
      </div>
      {needsRefund > 0 && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300"
        >
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
          <span>
            {needsRefund} order{needsRefund > 1 ? "s were" : " was"} paid after the stock sold out and need a refund.
            See the Orders tab.
          </span>
        </p>
      )}
      <div className="grid grid-cols-2 gap-4">
        <Card size="sm">
          <CardHeader>
            <CardDescription>Paid orders</CardDescription>
            <CardTitle className="text-2xl font-bold tabular-nums">{data ? (paid?.count ?? 0) : "–"}</CardTitle>
          </CardHeader>
        </Card>
        <Card size="sm">
          <CardHeader>
            <CardDescription>Takings</CardDescription>
            <CardTitle className="text-2xl font-bold tabular-nums">
              {data ? formatMoney(paid?.total ?? 0, currency) : "–"}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>By item</CardTitle>
          <CardDescription>Collected means the code has been scanned.</CardDescription>
        </CardHeader>
        <CardContent>
          {!data ? (
            <Skeleton className="h-24 w-full" />
          ) : data.listings.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing is on sale yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead className="text-right">Sold</TableHead>
                  <TableHead className="text-right">Collected</TableHead>
                  <TableHead className="text-right">Left</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.listings.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="font-medium">{l.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{l.sold}</TableCell>
                    <TableCell className="text-right tabular-nums">{l.redeemed}</TableCell>
                    <TableCell className={`text-right tabular-nums ${l.stockQty === 0 ? "font-medium text-destructive" : ""}`}>
                      {l.stockQty}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
