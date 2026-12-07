"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, api } from "@/lib/api";
import { useApi } from "@/lib/session";
import type { Currency } from "@/lib/api";
import { MeetGreetSlots } from "./MeetGreetSlots";
import {
  ModuleSettingsForm,
  fieldErrors,
  hasSettings,
  initialValues,
  toConfig,
  type SettingsSchema,
  type Values,
} from "./ModuleSettingsForm";

interface Manifest {
  key: string;
  name: string;
  version: string;
  description?: string;
  requiredRoles: string[];
  /** JSON Schema of the module's settings; the form is built from it. */
  settings?: SettingsSchema;
}
interface EventModuleRow {
  moduleKey: string;
  enabled: boolean;
  config: unknown;
}

export function ModulesPanel({ eventId, currency }: { eventId: string; currency: Currency }) {
  const { data: manifests } = useApi<Manifest[]>("/modules");
  const { data: rows, reload } = useApi<EventModuleRow[]>(`/events/${eventId}/modules`);

  if (!manifests || !rows) return <Skeleton className="h-48 w-full" />;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Plug features into this event. Each module has its own settings.</p>
      {manifests.map((m) => {
        const row = rows.find((r) => r.moduleKey === m.key);
        return (
          <div key={m.key} className="space-y-4">
            <ModuleCard manifest={m} eventId={eventId} row={row} onSaved={reload} />
            {/* Module-specific admin screen, shown once the module is on. */}
            {m.key === "meet-greet" && row?.enabled && <MeetGreetSlots eventId={eventId} currency={currency} />}
          </div>
        );
      })}
    </div>
  );
}

function ModuleCard({
  manifest,
  eventId,
  row,
  onSaved,
}: {
  manifest: Manifest;
  eventId: string;
  row?: EventModuleRow;
  onSaved: () => void;
}) {
  const schema = manifest.settings ?? {};
  const withForm = hasSettings(schema);
  const [values, setValues] = useState<Values>(() => initialValues(schema, row?.config));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const enabled = row?.enabled ?? false;

  async function save(nextEnabled: boolean) {
    setError(undefined);
    setErrors({});
    let config: Values = {};
    // Switching off keeps what was saved; only turning on or saving needs a valid form.
    if (withForm && nextEnabled) {
      const built = toConfig(schema, values);
      if (Object.keys(built.errors).length > 0) return setErrors(built.errors);
      config = built.config ?? {};
    } else if (withForm) {
      config = (row?.config as Values | undefined) ?? toConfig(schema, values).config ?? {};
    }
    setBusy(true);
    try {
      await api(`/events/${eventId}/modules/${manifest.key}`, {
        method: "PUT",
        body: JSON.stringify({ enabled: nextEnabled, config }),
      });
      toast.success(nextEnabled ? `${manifest.name} is on` : `${manifest.name} is off`);
      onSaved();
    } catch (err) {
      const fields = fieldErrors(err);
      if (Object.keys(fields).length > 0) setErrors(fields);
      else setError(err instanceof ApiError ? err.message : "Couldn't save.");
    }
    setBusy(false);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {manifest.name} <Badge variant={enabled ? "default" : "secondary"}>{enabled ? "On" : "Off"}</Badge>
        </CardTitle>
        <CardDescription>
          {manifest.description ?? `v${manifest.version}`}
          {manifest.requiredRoles.length > 0 && ` Needs participants with role: ${manifest.requiredRoles.join(", ")}.`}
        </CardDescription>
      </CardHeader>
      {withForm && (
        <CardContent className="grid gap-3">
          <ModuleSettingsForm
            eventId={eventId}
            schema={schema}
            values={values}
            onValuesChange={(v) => {
              setValues(v);
              setErrors({});
            }}
            errors={errors}
          />
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </CardContent>
      )}
      <CardFooter className="gap-2">
        {(!enabled || withForm) && (
          <Button disabled={busy} onClick={() => save(true)}>
            {enabled ? "Save settings" : "Turn on"}
          </Button>
        )}
        {enabled && (
          <Button variant="outline" disabled={busy} onClick={() => save(false)}>
            Turn off
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}
