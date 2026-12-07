"use client";

import { useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { type Me, acceptInvitation, adminOrganizers, useApi } from "@/lib/session";
import { api } from "@/lib/api";

/** Landing page for the link in an invitation email. */
export function AcceptInvitation({ id }: { id: string }) {
  const { data: me, error } = useApi<Me>("/me");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const here = `/accept-invitation/${id}`;

  async function accept() {
    setProblem(undefined);
    setBusy(true);
    try {
      await acceptInvitation(id);
      // Scanners belong on the scan screen; admins on the dashboard.
      const after = await api<Me>("/me");
      window.location.assign(adminOrganizers(after).length > 0 ? "/admin" : "/scan");
    } catch (e) {
      setProblem(
        e instanceof Error && e.message
          ? `${e.message} Check you're signed in with the email the invitation was sent to.`
          : "Couldn't accept the invitation.",
      );
      setBusy(false);
    }
  }

  return (
    <Card className="mx-auto mt-6 max-w-sm">
      <CardHeader>
        <CardTitle className="text-xl">Join the team</CardTitle>
        <CardDescription>
          {me?.user
            ? `Signed in as ${me.user.email}. Accept to join.`
            : "Sign in, or create an account, with the email address this invitation was sent to."}
        </CardDescription>
      </CardHeader>
      {problem && (
        <CardContent>
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        </CardContent>
      )}
      <CardFooter className="mt-4 flex-col items-stretch gap-2">
        {!me && !error ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : me?.user ? (
          <Button size="lg" onClick={accept} disabled={busy}>
            {busy ? "Joining…" : "Accept invitation"}
          </Button>
        ) : (
          <>
            <a href={`/signup?next=${encodeURIComponent(here)}`} className={buttonVariants({ size: "lg" })}>
              Create an account
            </a>
            <a
              href={`/login?next=${encodeURIComponent(here)}`}
              className={buttonVariants({ size: "lg", variant: "outline" })}
            >
              I already have an account
            </a>
          </>
        )}
      </CardFooter>
    </Card>
  );
}
