"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import { API_BASE, ApiError, api } from "@/lib/api";

export interface Me {
  user: { id: string; email: string } | null;
  organizers: {
    id: string;
    name: string;
    role: string;
    paymentConnected: boolean;
  }[];
}

/** Roles that can manage events; the rest (gate, booth) can only scan. */
export const ADMIN_ROLES = ["owner", "admin"];

/** Fetches a path and keeps it fresh; call `reload` after changing something. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<ApiError>();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    api<T>(path)
      .then((d) => {
        if (cancelled) return;
        setData(d);
        setError(undefined);
      })
      .catch((e: ApiError) => {
        if (!cancelled) setError(e);
      });
    return () => {
      cancelled = true;
    };
  }, [path, tick]);

  return {
    data,
    error,
    loading: path !== null && data === undefined && error === undefined,
    reload: () => setTick((n) => n + 1),
  };
}

/** Redirects to /login when signed out. Returns the session once known. */
export function useRequireMe() {
  const router = useRouter();
  const { data: me, error, reload } = useApi<Me>("/me");

  useEffect(() => {
    if (me && !me.user) {
      const next = window.location.pathname;
      router.replace(`/login?next=${encodeURIComponent(next)}`);
    }
  }, [me, router]);

  return { me: me?.user ? me : undefined, error, reload };
}

async function authCall(path: string, body: unknown) {
  const res = await fetch(`${API_BASE}/api/auth/${path}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let message = "Something went wrong. Please try again.";
    try {
      message = ((await res.json()) as { message?: string }).message ?? message;
    } catch {}
    throw new Error(message);
  }
}

export const signIn = (email: string, password: string) =>
  authCall("sign-in/email", { email, password });
export const signUp = (name: string, email: string, password: string) =>
  authCall("sign-up/email", { name, email, password });
export const signOut = () => authCall("sign-out", {});
export const acceptInvitation = (invitationId: string) =>
  authCall("organization/accept-invitation", { invitationId });

/** The signed-in staff session, provided once by the staff layout. */
export const MeContext = createContext<Me | null>(null);

export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe must be used inside the staff layout");
  return me;
}

/** Organizers this person can manage (owner / admin). */
export function adminOrganizers(me: Me) {
  return me.organizers.filter((o) => ADMIN_ROLES.includes(o.role));
}

/** Which organizer the admin screens are showing. Set by the sidebar switcher. */
export const OrganizerContext = createContext<{
  organizerId: string;
  setOrganizerId: (id: string) => void;
} | null>(null);

export function useOrganizer(): { id: string; name: string; paymentConnected: boolean } {
  const me = useMe();
  const ctx = useContext(OrganizerContext);
  const admin = adminOrganizers(me);
  const org = admin.find((o) => o.id === ctx?.organizerId) ?? admin[0];
  if (!org) throw new Error("No admin organizer");
  return org;
}

export function useOrganizerSwitch() {
  const ctx = useContext(OrganizerContext);
  if (!ctx) throw new Error("useOrganizerSwitch must be used inside the staff layout");
  return ctx;
}
