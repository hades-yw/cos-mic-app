"use client";

import { Trash2Icon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ApiError, api } from "@/lib/api";
import { useApi, useOrganizer } from "@/lib/session";
import { ConfirmDialog } from "../staff/ConfirmDialog";
import { AdminOnly, Field, PageHeader } from "../staff/parts";

export function SettingsPage() {
  return (
    <AdminOnly>
      <Settings />
    </AdminOnly>
  );
}

function Settings() {
  const org = useOrganizer();
  return (
    <div className="space-y-6">
      <PageHeader title="Team & payments" description={`Settings for ${org.name}.`} />
      <PaymentCard key={`p-${org.id}`} organizerId={org.id} connected={org.paymentConnected} />
      <TeamCard key={`t-${org.id}`} organizerId={org.id} />
    </div>
  );
}

function PaymentCard({ organizerId, connected }: { organizerId: string; connected: boolean }) {
  const [open, setOpen] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [salt, setSalt] = useState("");
  const [sandbox, setSandbox] = useState(true);
  const [webhookUrl, setWebhookUrl] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(connected);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    setBusy(true);
    try {
      const res = await api<{ webhookUrl: string }>(`/organizers/${organizerId}/payment`, {
        method: "PUT",
        body: JSON.stringify({ provider: "hitpay", apiKey: apiKey.trim(), salt: salt.trim(), sandbox }),
      });
      setWebhookUrl(res.webhookUrl);
      setDone(true);
      setApiKey("");
      setSalt("");
      toast.success("HitPay connected");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't save the credentials.");
    }
    setBusy(false);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Payments <Badge variant={done ? "default" : "secondary"}>{done ? "Connected" : "Not connected"}</Badge>
        </CardTitle>
        <CardDescription>
          {done
            ? "Buyers pay into your own HitPay account."
            : "Connect your HitPay account before you publish an event, or buyers can't pay."}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {open && (
          <form onSubmit={submit} className="grid gap-4">
            <Field label="API key">
              <Input
                required
                type="password"
                autoComplete="off"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
            </Field>
            <Field label="Webhook salt">
              <Input
                required
                type="password"
                autoComplete="off"
                value={salt}
                onChange={(e) => setSalt(e.target.value)}
              />
            </Field>
            <Label>
              <Checkbox checked={sandbox} onCheckedChange={(v) => setSandbox(v === true)} />
              Sandbox (testing) account
            </Label>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="flex items-center gap-3">
              <Button type="submit" disabled={busy}>
                {busy ? "Saving…" : "Save"}
              </Button>
              <span className="text-xs text-muted-foreground">Keys are stored encrypted and never shown again.</span>
            </div>
          </form>
        )}
        {webhookUrl && (
          <div className="rounded-lg border bg-muted/50 p-3">
            <p className="text-sm font-medium">Last step: add this webhook in your HitPay dashboard</p>
            <p className="text-xs text-muted-foreground">
              Developers → Webhook Endpoints → New, subscribe to payment_request.completed.
            </p>
            <code className="mt-2 block break-all rounded bg-background p-2 text-xs">{webhookUrl}</code>
          </div>
        )}
      </CardContent>
      <CardFooter>
        <Button variant="outline" onClick={() => setOpen((o) => !o)}>
          {open ? "Close" : done ? "Update HitPay" : "Connect HitPay"}
        </Button>
      </CardFooter>
    </Card>
  );
}

interface PendingInvite {
  id: string;
  email: string;
  role: string;
  expiresAt: string;
}

interface TeamMember {
  memberId: string;
  userId: string;
  email: string;
  name: string;
  role: string;
}

const ROLE_LABEL: Record<string, string> = {
  owner: "Owner",
  admin: "Admin (manages events)",
  gate: "Gate (scan only)",
  booth: "Booth (scan only)",
};

function TeamCard({ organizerId }: { organizerId: string }) {
  const { data: team, reload } = useApi<TeamMember[]>(`/organizers/${organizerId}/members`);
  const { data: invites, reload: reloadInvites } = useApi<PendingInvite[]>(`/organizers/${organizerId}/invitations`);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("gate");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<TeamMember>();

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    setBusy(true);
    try {
      const res = await api<{ invited: boolean }>(`/organizers/${organizerId}/members`, {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), role }),
      });
      toast.success(res.invited ? `Invitation emailed to ${email.trim()}` : "Added to the team");
      setEmail("");
      reload();
      reloadInvites();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't add them.");
    }
    setBusy(false);
  }

  async function revoke(i: PendingInvite) {
    try {
      await api(`/organizers/${organizerId}/invitations/${i.id}`, { method: "DELETE" });
      toast.success(`Invitation to ${i.email} cancelled`);
      reloadInvites();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't cancel the invitation.");
    }
  }

  async function remove(m: TeamMember) {
    try {
      await api(`/organizers/${organizerId}/members/${m.memberId}`, { method: "DELETE" });
      toast.success(`${m.email} removed`);
      reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't remove them.");
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Team</CardTitle>
        <CardDescription>Gate and booth staff can scan. Admins can also manage events.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {team === undefined ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead>Role</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {team.map((m) => (
                <TableRow key={m.memberId}>
                  <TableCell>
                    <span className="block font-medium">{m.name}</span>
                    <span className="block text-xs text-muted-foreground">{m.email}</span>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{ROLE_LABEL[m.role] ?? m.role}</TableCell>
                  <TableCell className="text-right">
                    {m.role !== "owner" && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove ${m.email}`}
                        onClick={() => setRemoving(m)}
                      >
                        <Trash2Icon />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <form onSubmit={add} className="flex flex-wrap items-end gap-2">
          <Field label="Add or invite by email" className="min-w-52 flex-1">
            <Input
              required
              type="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Role">
            <NativeSelect value={role} onChange={(e) => setRole(e.target.value)}>
              <NativeSelectOption value="gate">Gate (scan only)</NativeSelectOption>
              <NativeSelectOption value="booth">Booth (scan only)</NativeSelectOption>
              <NativeSelectOption value="admin">Admin</NativeSelectOption>
            </NativeSelect>
          </Field>
          <Button type="submit" disabled={busy}>
            Add
          </Button>
        </form>
        <p className="text-xs text-muted-foreground">
          People who already have an account join straight away. Everyone else gets an email with a link to join.
        </p>
        {invites && invites.length > 0 && (
          <div>
            <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Waiting to join</h3>
            <ul className="mt-2 divide-y rounded-lg border text-sm">
              {invites.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0 truncate">
                    {i.email} <span className="text-muted-foreground">· {ROLE_LABEL[i.role] ?? i.role}</span>
                  </span>
                  <Button variant="ghost" size="sm" onClick={() => revoke(i)}>
                    Cancel
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </CardContent>
      <ConfirmDialog
        open={removing !== undefined}
        onOpenChange={(o) => !o && setRemoving(undefined)}
        title="Remove from the team?"
        description={`${removing?.email ?? "They"} will lose access to this organizer straight away.`}
        confirmLabel="Remove"
        destructive
        onConfirm={() => removing && remove(removing)}
      />
    </Card>
  );
}
