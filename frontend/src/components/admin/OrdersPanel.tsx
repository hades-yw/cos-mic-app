"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ApiError, api, type AdminOrder, type Currency } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { useApi } from "@/lib/session";
import { ConfirmDialog } from "../staff/ConfirmDialog";

const FILTERS = ["all", "paid", "pending", "refund_required", "refunding", "refunded", "expired"] as const;

const STATUS_VARIANT: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  paid: "default",
  pending: "secondary",
  refund_required: "destructive",
  refunding: "destructive",
  refunded: "outline",
  expired: "outline",
  failed: "destructive",
};

export function OrdersPanel({
  eventId,
  currency,
  needsRefund,
  stuck = 0,
  onChanged,
}: {
  eventId: string;
  currency: Currency;
  /** Orders paid after the stock sold out. */
  needsRefund: number;
  /** Whole-order refunds still in flight. */
  stuck?: number;
  onChanged: () => void;
}) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const { data: orders, reload } = useApi<AdminOrder[]>(
    `/events/${eventId}/orders${filter === "all" ? "" : `?status=${filter}`}`,
  );
  const [refunding, setRefunding] = useState<AdminOrder>();

  async function refund(o: AdminOrder) {
    try {
      await api(`/orders/${o.id}/refund`, { method: "POST" });
      toast.success(`Refunded ${formatMoney(o.total, currency)}`);
      reload();
      onChanged();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "The refund didn't go through.");
    }
  }

  return (
    <div className="space-y-4">
      {needsRefund > 0 && filter !== "refund_required" && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive"
        >
          <span>
            {needsRefund} order{needsRefund === 1 ? " was" : "s were"} paid after the items sold out. The buyer
            {needsRefund === 1 ? " is" : "s are"} owed a refund.
          </span>
          <Button size="sm" variant="outline" onClick={() => setFilter("refund_required")}>
            Show {needsRefund === 1 ? "it" : "them"}
          </Button>
        </div>
      )}
      {stuck > 0 && filter !== "refunding" && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive"
        >
          <span>
            {stuck} refund{stuck === 1 ? " is" : "s are"} in progress. If it stays that way for more than 10
            minutes, check the payment in HitPay before refunding again, so the buyer is not paid twice.
          </span>
          <Button size="sm" variant="outline" onClick={() => setFilter("refunding")}>
            Show {stuck === 1 ? "it" : "them"}
          </Button>
        </div>
      )}
      <div className="flex justify-end">
        <NativeSelect
          aria-label="Filter orders"
          value={filter}
          onChange={(e) => setFilter(e.target.value as typeof filter)}
        >
          {FILTERS.map((f) => (
            <NativeSelectOption key={f} value={f}>
              {f.replace("_", " ")}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      {orders === undefined ? (
        <Skeleton className="h-40 w-full" />
      ) : orders.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">No orders.</p>
      ) : (
        <Card className="overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Buyer</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="pr-4 text-right">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.map((o) => (
                <TableRow key={o.id}>
                  <TableCell className="pl-4">
                    <span className="block max-w-28 truncate font-medium sm:max-w-56">{o.buyerContact}</span>
                    <span className="block text-xs text-muted-foreground">
                      {new Date(o.createdAt).toLocaleString("en-MY", { dateStyle: "medium", timeStyle: "short" })} ·{" "}
                      {o.id.slice(0, 8)}
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(o.total, currency)}</TableCell>
                  <TableCell className="pr-4">
                    <div className="flex items-center justify-end gap-2">
                      <Badge variant={STATUS_VARIANT[o.paymentStatus] ?? "secondary"}>
                        {o.paymentStatus.replace("_", " ")}
                      </Badge>
                      {o.paymentStatus === "paid" && o.refundedAmount > 0 && (
                        <span className="text-xs text-muted-foreground">
                          {formatMoney(o.refundedAmount, currency)} refunded
                        </span>
                      )}
                      {(o.paymentStatus === "paid" || o.paymentStatus === "refund_required" || o.paymentStatus === "refunding") && (
                        <Button variant="destructive" size="sm" onClick={() => setRefunding(o)}>
                          Refund
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <ConfirmDialog
        open={refunding !== undefined}
        onOpenChange={(o) => !o && setRefunding(undefined)}
        title={refunding ? `Refund ${formatMoney(refunding.total - refunding.refundedAmount, currency)}?` : "Refund?"}
        description={
          refunding ? `The money goes back to ${refunding.buyerContact}. Their unused codes will stop working.` : ""
        }
        confirmLabel="Refund"
        destructive
        onConfirm={() => refunding && refund(refunding)}
      />
    </div>
  );
}
