"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ApiError, api, type Currency } from "@/lib/api";
import { formatMoney, formatSlotTime, parseMoney } from "@/lib/format";
import { useApi } from "@/lib/session";
import { ConfirmDialog } from "../staff/ConfirmDialog";
import { Field } from "../staff/parts";

interface Slot {
  id: string;
  listingId: string;
  cosplayer: string;
  startsAt: string;
  endsAt: string;
  capacity: number;
  remaining: number;
  price: number;
  cancelled: boolean;
}
interface Participation {
  id: string;
  profileId: string;
  role: string;
}
interface Profile {
  id: string;
  displayName: string;
}

const DURATIONS = [10, 15, 20, 30, 45, 60];

/** Times are entered in the event's timezone (UTC+8 in MY, SG and China). */
const toIso = (date: string, time: string, addMinutes = 0) =>
  new Date(new Date(`${date}T${time}:00+08:00`).getTime() + addMinutes * 60_000).toISOString();

export function MeetGreetSlots({ eventId, currency }: { eventId: string; currency: Currency }) {
  const base = `/events/${eventId}/m/meet-greet`;
  const { data: slots, reload } = useApi<Slot[]>(`${base}/admin/slots`);
  const { data: parts } = useApi<Participation[]>(`/events/${eventId}/participations`);
  const { data: profiles } = useApi<Profile[]>("/profiles");
  const cosplayers = (parts ?? []).filter((p) => p.role === "cosplayer");

  const [who, setWho] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("14:00");
  const [minutes, setMinutes] = useState(15);
  const [count, setCount] = useState("1");
  const [capacity, setCapacity] = useState("1");
  const [price, setPrice] = useState("0");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState<Slot>();
  const [copyFrom, setCopyFrom] = useState("");
  const [copyTo, setCopyTo] = useState("");
  const [copying, setCopying] = useState(false);

  const nameOf = (p: Participation) => profiles?.find((x) => x.id === p.profileId)?.displayName ?? "Cosplayer";
  const chosen = who || cosplayers[0]?.id || "";

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    const minor = parseMoney(price);
    const cap = Number(capacity);
    const n = Number(count);
    if (!chosen) return setError("Add a cosplayer to this event first (Listings tab).");
    if (Number.isNaN(minor)) return setError("Enter a price like 0 or 15.50.");
    if (!Number.isInteger(cap) || cap < 1) return setError("Places per slot must be 1 or more.");
    if (!Number.isInteger(n) || n < 1 || n > 20) return setError("Add between 1 and 20 slots at a time.");
    setBusy(true);
    let made = 0;
    try {
      // Back-to-back slots, one after another from the start time.
      for (let i = 0; i < n; i++) {
        await api(`${base}/slots`, {
          method: "POST",
          body: JSON.stringify({
            participationId: chosen,
            startsAt: toIso(date, time, i * minutes),
            endsAt: toIso(date, time, (i + 1) * minutes),
            capacity: cap,
            price: minor,
          }),
        });
        made++;
      }
      toast.success(made === 1 ? "Slot added" : `${made} slots added`);
    } catch (err) {
      setError(
        `${made > 0 ? `${made} added, then stopped: ` : ""}${err instanceof ApiError ? err.message : "Couldn't add the slot."}`,
      );
    }
    reload();
    setBusy(false);
  }

  // Days that have at least one live slot, in the event's time zone.
  const slotDays = [
    ...new Set(
      (slots ?? [])
        .filter((s) => !s.cancelled)
        .map((s) => new Date(s.startsAt).toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" })),
    ),
  ].sort();

  async function copyDay(e: React.FormEvent) {
    e.preventDefault();
    setCopying(true);
    try {
      const res = await api<{ created: number; skipped: string[] }>(`${base}/slots/copy-day`, {
        method: "POST",
        body: JSON.stringify({ fromDate: copyFrom || slotDays[0], toDate: copyTo }),
      });
      if (res.skipped.length === 0) toast.success(`Copied ${res.created} slot${res.created === 1 ? "" : "s"}`);
      else
        toast.warning(`Copied ${res.created}. ${res.skipped.length} skipped because they clash with existing slots.`);
      reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't copy the day.");
    }
    setCopying(false);
  }

  async function cancel(s: Slot) {
    try {
      const res = await api<{ booked: number }>(`${base}/slots/${s.id}/cancel`, { method: "POST" });
      if (res.booked === 0) {
        toast.success("Slot cancelled");
      } else {
        // Nobody can book it now; refund the people who already did.
        const refunds = await api<{ refunded: number; partial: number; failed: string[] }>(
          `/listings/${s.listingId}/refund-orders`,
          { method: "POST" },
        );
        const done = refunds.refunded + refunds.partial;
        if (refunds.failed.length === 0)
          toast.success(`Slot cancelled. ${done} booking${done === 1 ? "" : "s"} refunded.`);
        else
          toast.warning(
            `Slot cancelled. ${done} refunded, ${refunds.failed.length} failed. Refund those from the Orders tab.`,
          );
      }
      reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't cancel the slot.");
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Slots</CardTitle>
        <CardDescription>
          Each slot is a bookable time with a cosplayer. Buyers pay like any other item.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        <form onSubmit={create} className="grid gap-4 rounded-lg border p-3">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Cosplayer">
              <NativeSelect className="w-full" value={chosen} onChange={(e) => setWho(e.target.value)}>
                {cosplayers.length === 0 && <NativeSelectOption value="">No cosplayers yet</NativeSelectOption>}
                {cosplayers.map((p) => (
                  <NativeSelectOption key={p.id} value={p.id}>
                    {nameOf(p)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Date">
              <Input required type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="First slot starts">
              <Input required type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </Field>
            <Field label="Minutes per slot">
              <NativeSelect className="w-full" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
                {DURATIONS.map((d) => (
                  <NativeSelectOption key={d} value={d}>
                    {d}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Number of slots" hint="Created back to back">
              <Input inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} />
            </Field>
            <Field label="Places per slot">
              <Input inputMode="numeric" value={capacity} onChange={(e) => setCapacity(e.target.value)} />
            </Field>
            <Field label={`Price (${currency}), 0 for free`}>
              <Input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
            </Field>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div>
            <Button type="submit" disabled={busy}>
              {busy ? "Adding…" : "Add slots"}
            </Button>
          </div>
        </form>

        {slotDays.length > 0 && (
          <form onSubmit={copyDay} className="flex flex-wrap items-end gap-3 rounded-lg border p-3">
            <Field label="Copy the slots of">
              <NativeSelect value={copyFrom || slotDays[0]} onChange={(e) => setCopyFrom(e.target.value)}>
                {slotDays.map((d) => (
                  <NativeSelectOption key={d} value={d}>
                    {d}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field label="to this day">
              <Input required type="date" value={copyTo} onChange={(e) => setCopyTo(e.target.value)} />
            </Field>
            <Button type="submit" variant="outline" disabled={copying}>
              {copying ? "Copying…" : "Copy day"}
            </Button>
          </form>
        )}

        {slots && slots.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead className="text-right">Booked</TableHead>
                <TableHead className="text-right">Price</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {slots.map((s) => (
                <TableRow key={s.id} className={s.cancelled ? "opacity-60" : undefined}>
                  <TableCell>
                    <span className="block font-medium">{s.cosplayer}</span>
                    <span className="block text-xs text-muted-foreground">{formatSlotTime(s.startsAt, s.endsAt)}</span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {s.capacity - s.remaining}/{s.capacity}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(s.price, currency)}</TableCell>
                  <TableCell className="text-right">
                    {s.cancelled ? (
                      <Badge variant="outline">Cancelled</Badge>
                    ) : (
                      <Button variant="ghost" size="sm" onClick={() => setCancelling(s)}>
                        Cancel
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
      <ConfirmDialog
        open={cancelling !== undefined}
        onOpenChange={(o) => !o && setCancelling(undefined)}
        title="Cancel this slot?"
        description={
          cancelling
            ? `${cancelling.cosplayer}, ${formatSlotTime(cancelling.startsAt, cancelling.endsAt)}. Nobody can book it any more, and people who already booked are refunded.`
            : ""
        }
        confirmLabel="Cancel slot"
        destructive
        onConfirm={() => cancelling && cancel(cancelling)}
      />
    </Card>
  );
}
