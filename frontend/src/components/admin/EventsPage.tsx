"use client";

import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ApiError, api, type Currency, type EventSummary } from "@/lib/api";
import { formatDateRange } from "@/lib/format";
import { useApi, useOrganizer } from "@/lib/session";
import { AdminOnly, Field, PageHeader, StatusBadge } from "../staff/parts";

export function EventsPage() {
  return (
    <AdminOnly>
      <EventsList />
    </AdminOnly>
  );
}

function EventsList() {
  const org = useOrganizer();
  const { data: events, reload } = useApi<EventSummary[]>(`/organizers/${org.id}/events`);
  const [creating, setCreating] = useState<"event" | "store" | false>(false);

  return (
    <div className="space-y-6">
      <PageHeader
        title={org.name}
        description="Create an event, add what's on sale, then publish it."
        action={
          <div className="flex gap-2">
            {creating ? (
              <Button onClick={() => setCreating(false)} variant="outline">
                Cancel
              </Button>
            ) : (
              <>
                {!events?.some((e) => e.kind === "store") && (
                  <Button onClick={() => setCreating("store")} variant="outline">
                    <PlusIcon data-icon="inline-start" /> New merch store
                  </Button>
                )}
                <Button onClick={() => setCreating("event")}>
                  <PlusIcon data-icon="inline-start" /> New event
                </Button>
              </>
            )}
          </div>
        }
      />

      {creating && (
        <NewEvent
          key={`${org.id}-${creating}`}
          organizerId={org.id}
          kind={creating}
          onDone={() => {
            setCreating(false);
            reload();
          }}
        />
      )}

      {events === undefined ? (
        <Skeleton className="h-40 w-full" />
      ) : events.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No events yet. Create your first one.
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Event</TableHead>
                <TableHead>Dates</TableHead>
                <TableHead className="pr-4 text-right">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {events.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="pl-4 font-medium">
                    <Link href={`/admin/events/${e.id}`} className="hover:text-primary hover:underline">
                      {e.name}
                    </Link>
                    {e.kind === "store" && <Badge variant="outline" className="ml-2">Store</Badge>}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {e.kind === "store" ? "Always open" : formatDateRange(e.dateStart, e.dateEnd)}
                  </TableCell>
                  <TableCell className="pr-4 text-right">
                    <span className="inline-flex items-center gap-2">
                      {!!e.needsRefund && (
                        <Link href={`/admin/events/${e.id}?tab=orders`} className="inline-flex">
                          <Badge variant="destructive">{e.needsRefund} to refund</Badge>
                        </Link>
                      )}
                      <StatusBadge status={e.status} />
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}

/** A store has no dates that matter, so it is open from now until far in the future. */
const STORE_END = "2100-01-01T00:00:00.000Z";

function NewEvent({ organizerId, kind, onDone }: { organizerId: string; kind: "event" | "store"; onDone: () => void }) {
  const store = kind === "store";
  const [name, setName] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [venue, setVenue] = useState("");
  const [currency, setCurrency] = useState<Currency>("MYR");
  const [passFee, setPassFee] = useState(false);
  const [feeRate, setFeeRate] = useState("0");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    const rate = Number(feeRate);
    if (!(rate >= 0 && rate <= 100)) return setError("Fee must be between 0 and 100%.");
    setBusy(true);
    try {
      await api("/events", {
        method: "POST",
        body: JSON.stringify({
          organizerId,
          kind,
          name: name.trim(),
          venue: venue.trim() || undefined,
          currency,
          dateStart: store ? new Date().toISOString() : new Date(`${start}T00:00:00`).toISOString(),
          dateEnd: store ? STORE_END : new Date(`${end || start}T23:59:00`).toISOString(),
          feePolicy: { mode: passFee ? "pass_through" : "absorb", default: { ratePercent: rate } },
        }),
      });
      toast.success(store ? "Draft store created" : "Draft event created");
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't create the event.");
      setBusy(false);
    }
  }

  return (
    <Card>
      <form onSubmit={submit}>
        <CardHeader>
          <CardTitle>{store ? "New merch store" : "New event"}</CardTitle>
        </CardHeader>
        <CardContent className="mt-4 grid gap-4">
          <Field label={store ? "Store name" : "Event name"}>
            <Input required value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          {!store && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Starts">
                <Input required type="date" value={start} onChange={(e) => setStart(e.target.value)} />
              </Field>
              <Field label="Ends">
                <Input type="date" min={start} value={end} onChange={(e) => setEnd(e.target.value)} />
              </Field>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {!store && (
              <Field label="Venue">
                <Input value={venue} onChange={(e) => setVenue(e.target.value)} />
              </Field>
            )}
            <Field label="Currency">
              <NativeSelect
                className="w-full"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as Currency)}
              >
                <NativeSelectOption>MYR</NativeSelectOption>
                <NativeSelectOption>SGD</NativeSelectOption>
                <NativeSelectOption>CNY</NativeSelectOption>
              </NativeSelect>
            </Field>
          </div>
          <div className="grid items-end gap-4 sm:grid-cols-2">
            <Field label="Payment fee (%)">
              <Input inputMode="decimal" value={feeRate} onChange={(e) => setFeeRate(e.target.value)} />
            </Field>
            <Label className="pb-2">
              <Checkbox checked={passFee} onCheckedChange={(v) => setPassFee(v === true)} />
              Add the fee to the buyer&apos;s total
            </Label>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </CardContent>
        <CardFooter className="mt-4">
          <Button type="submit" disabled={busy}>
            {busy ? "Creating…" : store ? "Create draft store" : "Create draft event"}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
