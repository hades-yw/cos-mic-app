"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ApiError, api, type EventFull } from "@/lib/api";
import { ConfirmDialog } from "../staff/ConfirmDialog";
import { Field } from "../staff/parts";

const STATUSES = ["draft", "published", "live", "closed"] as const;

const STATUS_HELP: Record<(typeof STATUSES)[number] | "cancelled", string> = {
  draft: "Hidden from the public.",
  published: "Visible, and tickets and merch can be bought.",
  live: "The event is running. Same as published for buyers.",
  closed: "Visible, but nothing can be bought.",
  cancelled: "The event was cancelled and every paid order refunded.",
};

const toDateInput = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" });

export function OverviewPanel({
  event,
  paymentConnected,
  onSaved,
}: {
  event: EventFull;
  paymentConnected: boolean;
  onSaved: () => void;
}) {
  const [name, setName] = useState(event.name);
  const [venue, setVenue] = useState(event.venue ?? "");
  const [start, setStart] = useState(toDateInput(event.dateStart));
  const [end, setEnd] = useState(toDateInput(event.dateEnd));
  const [passFee, setPassFee] = useState(event.feePolicy.mode === "pass_through");
  const [feeRate, setFeeRate] = useState(String(event.feePolicy.default.ratePercent));
  const [refundable, setRefundable] = useState(event.refundable);
  const [cutoff, setCutoff] = useState(event.refundCutoff ? toDateInput(event.refundCutoff) : "");
  const [crowd, setCrowd] = useState(event.crowdLevel);
  const [maxOpen, setMaxOpen] = useState(String(event.maxOpenOrders));
  const [status, setStatus] = useState(event.status);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  async function cancelEvent() {
    setError(undefined);
    setBusy(true);
    try {
      const res = await api<{ refunded: number; failed: string[] }>(`/events/${event.id}/cancel`, { method: "POST" });
      if (res.failed.length > 0) {
        toast.error(
          `Event cancelled. ${res.refunded} refunded, ${res.failed.length} failed. Cancel again to retry them.`,
        );
      } else {
        toast.success(`Event cancelled. ${res.refunded} order${res.refunded === 1 ? "" : "s"} refunded.`);
      }
      setStatus("cancelled");
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't cancel the event.");
    }
    setBusy(false);
  }

  async function save() {
    setError(undefined);
    setBusy(true);
    try {
      await api(`/events/${event.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: name.trim(),
          venue: venue.trim(),
          status,
          dateStart: new Date(`${start}T00:00:00`).toISOString(),
          dateEnd: new Date(`${end || start}T23:59:00`).toISOString(),
          feePolicy: {
            ...event.feePolicy,
            mode: passFee ? "pass_through" : "absorb",
            default: { ...event.feePolicy.default, ratePercent: Number(feeRate) },
          },
          refundable,
          crowdLevel: crowd,
          maxOpenOrders: Number(maxOpen),
          refundCutoff: refundable && cutoff ? new Date(`${cutoff}T23:59:00`).toISOString() : null,
        }),
      });
      toast.success("Saved");
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't save.");
    }
    setBusy(false);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const open = Number(maxOpen);
    if (!Number.isInteger(open) || open < 1 || open > 50)
      return setError("Open orders per buyer must be between 1 and 50.");
    const rate = Number(feeRate);
    if (!(rate >= 0 && rate <= 100)) return setError("Fee must be between 0 and 100%.");
    const opensSales = (status === "published" || status === "live") && event.status !== status;
    if (opensSales && !paymentConnected) return setConfirmPublish(true);
    void save();
  }

  return (
    <Card>
      <form onSubmit={submit}>
        <CardHeader>
          <CardTitle>Event details</CardTitle>
          <CardDescription>Changes apply straight away.</CardDescription>
        </CardHeader>
        <CardContent className="mt-4 grid gap-4">
          <Field label="Status" hint={STATUS_HELP[status]}>
            <NativeSelect
              className="w-full"
              disabled={event.status === "cancelled"}
              value={status}
              onChange={(e) => setStatus(e.target.value as typeof status)}
            >
              {(event.status === "cancelled" ? [...STATUSES, "cancelled" as const] : STATUSES).map((s) => (
                <NativeSelectOption key={s}>{s}</NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Name">
            <Input required value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Starts">
              <Input required type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
            <Field label="Ends">
              <Input type="date" min={start} value={end} onChange={(e) => setEnd(e.target.value)} />
            </Field>
          </div>
          <Field label="Venue">
            <Input value={venue} onChange={(e) => setVenue(e.target.value)} />
          </Field>
          <div className="grid items-end gap-4 sm:grid-cols-2">
            <Field label={`Payment fee (${event.currency}, %)`}>
              <Input inputMode="decimal" value={feeRate} onChange={(e) => setFeeRate(e.target.value)} />
            </Field>
            <Label className="pb-2">
              <Checkbox checked={passFee} onCheckedChange={(v) => setPassFee(v === true)} />
              Add the fee to the buyer&apos;s total
            </Label>
          </div>
          <div className="grid items-end gap-4 sm:grid-cols-2">
            <Label className="pb-2">
              <Checkbox checked={refundable} onCheckedChange={(v) => setRefundable(v === true)} />
              Refundable
            </Label>
            {refundable && (
              <Field label="Refundable until">
                <Input type="date" value={cutoff} onChange={(e) => setCutoff(e.target.value)} />
              </Field>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Expected crowd on one network"
              hint="Sets how many requests one wifi or mobile address can make. Raise it for bigger events so people on the venue wifi aren't blocked."
            >
              <NativeSelect className="w-full" value={crowd} onChange={(e) => setCrowd(e.target.value as typeof crowd)}>
                <NativeSelectOption value="normal">A few hundred (default)</NativeSelectOption>
                <NativeSelectOption value="large">Around two thousand</NativeSelectOption>
                <NativeSelectOption value="massive">Several thousand or more</NativeSelectOption>
              </NativeSelect>
            </Field>
            <Field
              label="Unpaid orders per buyer"
              hint="Each unpaid order holds stock for 15 minutes. Stops one person tying up a sell-out."
            >
              <Input inputMode="numeric" value={maxOpen} onChange={(e) => setMaxOpen(e.target.value)} />
            </Field>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </CardContent>
        <CardFooter className="mt-4 justify-between">
          <Button type="submit" disabled={busy || event.status === "cancelled"}>
            {busy ? "Saving…" : "Save changes"}
          </Button>
          {event.status !== "cancelled" && event.status !== "closed" && (
            <Button type="button" variant="destructive" disabled={busy} onClick={() => setConfirmCancel(true)}>
              Cancel event
            </Button>
          )}
        </CardFooter>
      </form>
      <ConfirmDialog
        open={confirmPublish}
        onOpenChange={setConfirmPublish}
        title="Publish without payments?"
        description="HitPay isn't connected for this organizer, so buyers won't be able to pay. Publish anyway?"
        confirmLabel="Publish anyway"
        onConfirm={() => void save()}
      />
      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title="Cancel this event?"
        description="Sales stop and every paid order is refunded through your payment account. Tickets and passes stop working. This can't be undone."
        confirmLabel="Cancel event and refund"
        destructive
        onConfirm={() => void cancelEvent()}
      />
    </Card>
  );
}
