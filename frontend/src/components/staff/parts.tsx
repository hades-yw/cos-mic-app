"use client";

import { type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { adminOrganizers, useMe } from "@/lib/session";
import { cn } from "@/lib/utils";

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}

/** Label wrapped around its control, so the two are associated without ids. */
export function Field({
  label,
  hint,
  className,
  children,
}: {
  label: string;
  hint?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label className="flex-col items-stretch gap-1.5">
        <span>{label}</span>
        {children}
      </Label>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

const STATUS_VARIANT = {
  draft: "secondary",
  published: "default",
  live: "default",
  closed: "outline",
  cancelled: "destructive",
} as const;

export function StatusBadge({ status }: { status: keyof typeof STATUS_VARIANT }) {
  return <Badge variant={STATUS_VARIANT[status]}>{status}</Badge>;
}

/** Admin screens are for owners and admins; scanners are pointed to /scan. */
export function AdminOnly({ children }: { children: ReactNode }) {
  const me = useMe();
  if (adminOrganizers(me).length === 0) {
    return (
      <p className="rounded-xl border p-4 text-sm">
        Your role only allows scanning. Use the Scan page, or ask an admin for admin access.
      </p>
    );
  }
  return <>{children}</>;
}

export function errorText(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}
