"use client";

import { PencilIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, api, type Currency, type Listing } from "@/lib/api";
import { formatMoney, parseMoney, toMajor } from "@/lib/format";
import { useApi } from "@/lib/session";
import { Field } from "../staff/parts";

interface Profile {
  id: string;
  type: "cosplayer" | "vendor" | "activity_host";
  displayName: string;
}
interface Participation {
  id: string;
  profileId: string;
  role: string;
  boothLocation: string | null;
}
type AdminListing = Listing & { participationId: string | null };

export function CatalogPanel({ eventId, currency }: { eventId: string; currency: Currency }) {
  const { data: parts, reload: reloadParts } = useApi<Participation[]>(`/events/${eventId}/participations`);
  const { data: items, reload: reloadItems } = useApi<AdminListing[]>(`/events/${eventId}/listings`);
  const { data: profiles, reload: reloadProfiles } = useApi<Profile[]>("/profiles");

  if (!parts || !items) return <Skeleton className="h-48 w-full" />;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Event-wide</CardTitle>
          <CardDescription>Entry tickets and anything not sold by a specific participant.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <ListingList
            items={items.filter((l) => l.participationId === null)}
            currency={currency}
            onChanged={reloadItems}
          />
          <AddListing path={`/events/${eventId}/listings`} defaultType="ticket" onAdded={reloadItems} />
        </CardContent>
      </Card>

      {parts.map((p) => {
        const profile = profiles?.find((x) => x.id === p.profileId);
        return (
          <Card key={p.id}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                {profile?.displayName ?? "…"} <Badge variant="secondary">{p.role.replace("_", " ")}</Badge>
              </CardTitle>
              <CardDescription>
                {p.boothLocation ? `${p.boothLocation} · ` : ""}
                <span className="font-mono text-[11px] break-all" title="Used in module settings">
                  id: {p.id}
                </span>
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              <ListingList
                items={items.filter((l) => l.participationId === p.id)}
                currency={currency}
                onChanged={reloadItems}
              />
              <AddListing path={`/participations/${p.id}/listings`} defaultType="merch" onAdded={reloadItems} />
            </CardContent>
          </Card>
        );
      })}

      <AddParticipant
        eventId={eventId}
        profiles={profiles ?? []}
        onAdded={() => {
          reloadParts();
          reloadProfiles();
        }}
      />
    </div>
  );
}

function ListingList({
  items,
  currency,
  onChanged,
}: {
  items: AdminListing[];
  currency: Currency;
  onChanged: () => void;
}) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">Nothing listed yet.</p>;
  return (
    <ul className="divide-y rounded-lg border">
      {items.map((l) => (
        <ListingRow key={l.id} item={l} currency={currency} onChanged={onChanged} />
      ))}
    </ul>
  );
}

function ListingRow({
  item,
  currency,
  onChanged,
}: {
  item: AdminListing;
  currency: Currency;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(item.name);
  const [price, setPrice] = useState(toMajor(item.price));
  const [stock, setStock] = useState(String(item.stockQty));
  const [error, setError] = useState<string>();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const minor = parseMoney(price);
    const qty = Number(stock);
    if (Number.isNaN(minor)) return setError("Enter a price like 25 or 25.50.");
    if (!Number.isInteger(qty) || qty < 0) return setError("Stock must be a whole number.");
    try {
      await api(`/listings/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: name.trim(), price: minor, stockQty: qty }),
      });
      setEditing(false);
      setError(undefined);
      toast.success("Listing updated");
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't save.");
    }
  }

  if (!editing) {
    return (
      <li className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
        <span className="min-w-0 truncate">
          {item.name} <span className="text-muted-foreground">· {item.type}</span>
        </span>
        <span className="flex shrink-0 items-center gap-3">
          <span className="tabular-nums">{formatMoney(item.price, currency)}</span>
          <span className={`tabular-nums ${item.stockQty === 0 ? "font-medium text-destructive" : "text-muted-foreground"}`}>
            {item.stockQty} left
          </span>
          <Button variant="ghost" size="xs" onClick={() => setEditing(true)}>
            <PencilIcon data-icon="inline-start" /> Edit
          </Button>
        </span>
      </li>
    );
  }
  return (
    <li className="p-3">
      <form onSubmit={save} className="flex flex-wrap items-center gap-2">
        <Input aria-label="Name" required value={name} onChange={(e) => setName(e.target.value)} className="min-w-32 flex-1" />
        <Input aria-label="Price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} className="w-24" />
        <Input aria-label="Stock" inputMode="numeric" value={stock} onChange={(e) => setStock(e.target.value)} className="w-20" />
        <Button type="submit">Save</Button>
        <Button type="button" variant="outline" onClick={() => setEditing(false)}>
          Cancel
        </Button>
      </form>
      {error && (
        <p role="alert" className="mt-1 text-sm text-destructive">
          {error}
        </p>
      )}
    </li>
  );
}

/** Quick key-in: name, price, quantity. */
function AddListing({
  path,
  defaultType,
  onAdded,
}: {
  path: string;
  defaultType: "merch" | "ticket";
  onAdded: () => void;
}) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [stock, setStock] = useState("");
  const [type, setType] = useState(defaultType);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const minor = parseMoney(price);
    const qty = Number(stock);
    if (Number.isNaN(minor)) return setError("Enter a price like 25 or 25.50.");
    if (!Number.isInteger(qty) || qty < 0) return setError("Quantity must be a whole number.");
    setError(undefined);
    setBusy(true);
    try {
      await api(path, {
        method: "POST",
        body: JSON.stringify({ type, name: name.trim(), price: minor, stockQty: qty }),
      });
      setName("");
      setPrice("");
      setStock("");
      toast.success("Listing added");
      onAdded();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't add it.");
    }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
      <Input aria-label="Item name" placeholder="Item name" required value={name} onChange={(e) => setName(e.target.value)} className="min-w-32 flex-1" />
      <Input aria-label="Price" placeholder="Price" inputMode="decimal" required value={price} onChange={(e) => setPrice(e.target.value)} className="w-24" />
      <Input aria-label="Quantity" placeholder="Qty" inputMode="numeric" required value={stock} onChange={(e) => setStock(e.target.value)} className="w-20" />
      <NativeSelect aria-label="Type" value={type} onChange={(e) => setType(e.target.value as typeof type)}>
        <NativeSelectOption value="ticket">Ticket</NativeSelectOption>
        <NativeSelectOption value="merch">Merch</NativeSelectOption>
      </NativeSelect>
      <Button type="submit" disabled={busy}>Add</Button>
      {error && (
        <p role="alert" className="w-full text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}

const NEW = "__new__";

function AddParticipant({
  eventId,
  profiles,
  onAdded,
}: {
  eventId: string;
  profiles: Profile[];
  onAdded: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [profileId, setProfileId] = useState(NEW);
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<Profile["type"]>("vendor");
  const [role, setRole] = useState("vendor");
  const [booth, setBooth] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    setBusy(true);
    try {
      let id = profileId;
      if (id === NEW) {
        const p = await api<Profile>("/profiles", {
          method: "POST",
          body: JSON.stringify({ type: newType, displayName: newName.trim() }),
        });
        id = p.id;
      }
      await api(`/events/${eventId}/participations`, {
        method: "POST",
        body: JSON.stringify({ profileId: id, role, boothLocation: booth.trim() || undefined }),
      });
      setOpen(false);
      setNewName("");
      setBooth("");
      setProfileId(NEW);
      toast.success("Participant added");
      onAdded();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't add the participant.");
    }
    setBusy(false);
  }

  if (!open) {
    return (
      <Button variant="outline" onClick={() => setOpen(true)}>
        <PlusIcon data-icon="inline-start" /> Add participant
      </Button>
    );
  }
  return (
    <Card>
      <form onSubmit={submit}>
        <CardHeader>
          <CardTitle>Add participant</CardTitle>
          <CardDescription>A vendor, cosplayer or activity host taking part in this event.</CardDescription>
        </CardHeader>
        <CardContent className="mt-4 grid gap-4">
          <Field label="Who">
            <NativeSelect className="w-full" value={profileId} onChange={(e) => setProfileId(e.target.value)}>
              <NativeSelectOption value={NEW}>New profile…</NativeSelectOption>
              {profiles.map((p) => (
                <NativeSelectOption key={p.id} value={p.id}>
                  {p.displayName} ({p.type})
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          {profileId === NEW && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name">
                <Input required value={newName} onChange={(e) => setNewName(e.target.value)} />
              </Field>
              <Field label="Type">
                <NativeSelect className="w-full" value={newType} onChange={(e) => setNewType(e.target.value as Profile["type"])}>
                  <NativeSelectOption value="vendor">Vendor</NativeSelectOption>
                  <NativeSelectOption value="cosplayer">Cosplayer</NativeSelectOption>
                  <NativeSelectOption value="activity_host">Activity host</NativeSelectOption>
                </NativeSelect>
              </Field>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Role at this event">
              <NativeSelect className="w-full" value={role} onChange={(e) => setRole(e.target.value)}>
                <NativeSelectOption value="vendor">Vendor</NativeSelectOption>
                <NativeSelectOption value="cosplayer">Cosplayer</NativeSelectOption>
                <NativeSelectOption value="activity_host">Activity host</NativeSelectOption>
                <NativeSelectOption value="sponsor">Sponsor</NativeSelectOption>
              </NativeSelect>
            </Field>
            <Field label="Booth (optional)">
              <Input value={booth} onChange={(e) => setBooth(e.target.value)} />
            </Field>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>{busy ? "Adding…" : "Add to event"}</Button>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </CardContent>
      </form>
    </Card>
  );
}
