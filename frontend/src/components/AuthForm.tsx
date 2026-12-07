"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/i18n";
import { api } from "@/lib/api";
import { type Me, signIn, signUp } from "@/lib/session";
import { Field } from "./staff/parts";

/** Only follow same-site paths so a crafted link can't redirect off-site. */
function requestedNext(): string | null {
  const next = new URLSearchParams(window.location.search).get("next");
  return next && next.startsWith("/") && !next.startsWith("//") ? next : null;
}

/** Back where they were headed; otherwise organizers go to their dashboard and everyone else to the events. */
async function destination(): Promise<string> {
  const next = requestedNext();
  if (next) return next;
  const me = await api<Me>("/me").catch(() => null);
  return me && me.organizers.length > 0 ? "/admin" : "/";
}

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const t = useT();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    setBusy(true);
    try {
      if (mode === "signup") await signUp(name.trim(), email.trim(), password);
      else await signIn(email.trim(), password);
      // Full page load, not client navigation: Next keeps visited pages alive, so a
      // page that cached "signed out" would otherwise bounce back to login.
      window.location.assign(await destination());
    } catch (err) {
      setError(err instanceof Error ? err.message : t("auth.err"));
      setBusy(false);
    }
  }

  const login = mode === "login";
  return (
    <Card className="mx-auto mt-6 max-w-sm">
      <form onSubmit={submit}>
        <CardHeader>
          <CardTitle className="text-xl">{login ? t("auth.signInTitle") : t("auth.signUpTitle")}</CardTitle>
          <CardDescription>{login ? t("auth.signInDesc") : t("auth.signUpDesc")}</CardDescription>
        </CardHeader>
        <CardContent className="mt-4 grid gap-4">
          {!login && (
            <Field label={t("auth.name")}>
              <Input required value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
          )}
          <Field label={t("auth.email")}>
            <Input
              required
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label={t("auth.password")}>
            <Input
              required
              type="password"
              minLength={8}
              autoComplete={login ? "current-password" : "new-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </CardContent>
        <CardFooter className="mt-4 flex-col items-stretch gap-3">
          <Button type="submit" size="lg" disabled={busy}>
            {busy ? t("auth.wait") : login ? t("auth.signIn") : t("auth.createAccount")}
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            {login ? (
              <>
                {t("auth.newStaff")}{" "}
                <Link href="/signup" className="text-primary hover:underline">
                  {t("auth.createAccount")}
                </Link>
              </>
            ) : (
              <>
                {t("auth.haveAccount")}{" "}
                <Link href="/login" className="text-primary hover:underline">
                  {t("auth.signIn")}
                </Link>
              </>
            )}
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}
