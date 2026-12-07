"use client";

import { CopyIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, api, type EventFull } from "@/lib/api";
import { Field } from "../staff/parts";

interface Result {
  event: { id: string; name: string };
  copied: { participants: number; listings: number; modules: number };
  notes: string[];
}

/** Starts a new draft event from this one, so a yearly convention isn't set up from scratch. */
export function DuplicateEvent({ event }: { event: EventFull }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(`${event.name} (copy)`);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [participants, setParticipants] = useState(true);
  const [listings, setListings] = useState(true);
  const [modules, setModules] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<Result>();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    if (end && end < start) return setError("The event can't end before it starts.");
    setBusy(true);
    try {
      setResult(
        await api<Result>(`/events/${event.id}/duplicate`, {
          method: "POST",
          body: JSON.stringify({
            name: name.trim(),
            dateStart: start,
            dateEnd: end || start,
            include: { participants, listings, modules },
          }),
        }),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't duplicate the event.");
    }
    setBusy(false);
  }

  if (!open) {
    return (
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <CopyIcon /> Duplicate
      </Button>
    );
  }

  if (result) {
    return (
      <Card className="w-full">
        <CardHeader>
          <CardTitle>{result.event.name} is ready</CardTitle>
          <CardDescription>
            Copied {result.copied.participants} participant{result.copied.participants === 1 ? "" : "s"},{" "}
            {result.copied.listings} item{result.copied.listings === 1 ? "" : "s"} for sale and {result.copied.modules}{" "}
            module{result.copied.modules === 1 ? "" : "s"}. It&apos;s a draft, so nothing is public yet.
          </CardDescription>
        </CardHeader>
        {result.notes.length > 0 && (
          <CardContent>
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {result.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </CardContent>
        )}
        <CardFooter className="mt-4 gap-2">
          <Link href={`/admin/events/${result.event.id}`} className="text-sm font-medium text-primary hover:underline">
            Open the new event →
          </Link>
        </CardFooter>
      </Card>
    );
  }

  return (
    <Card className="w-full">
      <form onSubmit={submit}>
        <CardHeader>
          <CardTitle>Duplicate this event</CardTitle>
          <CardDescription>
            Same organizer, currency, fees and refund rules. Sales, orders and meet &amp; greet slots are never copied.
          </CardDescription>
        </CardHeader>
        <CardContent className="mt-4 grid gap-4">
          <Field label="Name">
            <Input required value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Starts">
              <Input required type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
            <Field label="Ends" hint="Leave empty for a one-day event">
              <Input type="date" min={start} value={end} onChange={(e) => setEnd(e.target.value)} />
            </Field>
          </div>
          <div className="grid gap-2">
            <Label>
              <Checkbox checked={participants} onCheckedChange={(v) => setParticipants(v === true)} />
              Participants (vendors, cosplayers, hosts) and their booths
            </Label>
            <Label>
              <Checkbox checked={listings} onCheckedChange={(v) => setListings(v === true)} />
              Items for sale, with their original stock
            </Label>
            <Label>
              <Checkbox checked={modules} onCheckedChange={(v) => setModules(v === true)} />
              Modules and their settings
            </Label>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </CardContent>
        <CardFooter className="mt-4 gap-2">
          <Button type="submit" disabled={busy}>
            {busy ? "Duplicating…" : "Create the copy"}
          </Button>
          <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>
            Cancel
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
