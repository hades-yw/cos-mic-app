"use client";

import { ArrowDownIcon, ArrowUpIcon, PlusIcon, XIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/lib/api";
import { useApi } from "@/lib/session";
import { Field } from "../staff/parts";

/** The part of a JSON Schema the settings form understands. Modules describe fields with `.meta()`. */
export interface SettingsSchema {
  properties?: Record<string, SettingsProperty>;
  required?: string[];
}

interface SettingsProperty {
  type?: "string" | "number" | "integer" | "boolean" | "array" | "object";
  enum?: string[];
  default?: unknown;
  title?: string;
  description?: string;
  /** Readable names for enum values. */
  enumLabels?: Record<string, string>;
  /** "participations": pick people from this event. */
  ui?: string;
  roles?: string[];
}

export type Values = Record<string, unknown>;

const humanize = (key: string) => key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());

export const hasSettings = (schema?: SettingsSchema) => Object.keys(schema?.properties ?? {}).length > 0;

/** Starting values: what is saved, else each field's default. */
export function initialValues(schema: SettingsSchema, config: unknown): Values {
  const saved = (config && typeof config === "object" ? config : {}) as Values;
  const out: Values = {};
  for (const [key, p] of Object.entries(schema.properties ?? {})) {
    const v = saved[key] ?? p.default;
    if (p.type === "array") out[key] = Array.isArray(v) ? v : [];
    else if (p.type === "boolean") out[key] = v === true;
    else if (p.type === "object" || (p.type === undefined && !p.enum))
      out[key] = v === undefined ? "" : JSON.stringify(v, null, 2);
    else out[key] = v === undefined || v === null ? "" : String(v);
  }
  return out;
}

/** Turns what was typed back into the config the module expects, or says what is wrong. */
export function toConfig(schema: SettingsSchema, values: Values): { config?: Values; errors: Record<string, string> } {
  const config: Values = {};
  const errors: Record<string, string> = {};
  const required = new Set(schema.required ?? []);
  for (const [key, p] of Object.entries(schema.properties ?? {})) {
    const raw = values[key];
    const label = p.title ?? humanize(key);
    if (p.type === "array") {
      if ((raw as unknown[]).length === 0 && required.has(key)) errors[key] = `${label}: pick at least one.`;
      config[key] = raw;
    } else if (p.type === "boolean") {
      config[key] = raw;
    } else if (typeof raw === "string" && raw.trim() === "") {
      if (required.has(key)) errors[key] = `${label} is required.`;
    } else if (p.type === "number" || p.type === "integer") {
      const n = Number(raw);
      if (Number.isNaN(n) || (p.type === "integer" && !Number.isInteger(n)))
        errors[key] = `${label} must be a whole number.`;
      else config[key] = n;
    } else if (p.type === "object" || (p.type === undefined && !p.enum)) {
      try {
        config[key] = JSON.parse(String(raw));
      } catch {
        errors[key] = `${label} isn't valid JSON.`;
      }
    } else {
      config[key] = String(raw);
    }
  }
  return { config, errors };
}

/** Settings form built from a module's own description of its settings. Controlled: the card owns the values. */
export function ModuleSettingsForm({
  eventId,
  schema,
  values,
  onValuesChange,
  errors,
}: {
  eventId: string;
  schema: SettingsSchema;
  values: Values;
  onValuesChange: (next: Values) => void;
  /** Problems to show under each field, by field name. */
  errors: Record<string, string>;
}) {
  const set = (key: string, value: unknown) => onValuesChange({ ...values, [key]: value });
  const shown = errors;
  return (
    <div className="grid gap-4">
      {Object.entries(schema.properties ?? {}).map(([key, p]) => {
        const label = p.title ?? humanize(key);
        const error = shown[key];
        let control: React.ReactNode;
        if (p.ui === "participations") {
          control = (
            <ParticipantPicker
              eventId={eventId}
              roles={p.roles}
              value={values[key] as string[]}
              onChange={(v) => set(key, v)}
            />
          );
        } else if (p.enum) {
          control = (
            <NativeSelect className="w-full" value={String(values[key])} onChange={(e) => set(key, e.target.value)}>
              {p.enum.map((v) => (
                <NativeSelectOption key={v} value={v}>
                  {p.enumLabels?.[v] ?? humanize(v)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          );
        } else if (p.type === "boolean") {
          return (
            <div key={key} className="grid gap-1.5">
              <Label>
                <Checkbox checked={values[key] === true} onCheckedChange={(v) => set(key, v === true)} />
                {label}
              </Label>
              {p.description && <p className="text-xs text-muted-foreground">{p.description}</p>}
              {error && <FieldError>{error}</FieldError>}
            </div>
          );
        } else if (p.type === "number" || p.type === "integer") {
          control = (
            <Input inputMode="numeric" value={String(values[key])} onChange={(e) => set(key, e.target.value)} />
          );
        } else if (p.type === "string") {
          control = <Input value={String(values[key])} onChange={(e) => set(key, e.target.value)} />;
        } else {
          // A field type this form doesn't know yet: edit it as JSON rather than hide it.
          control = (
            <Textarea
              rows={4}
              spellCheck={false}
              className="font-mono text-xs"
              value={String(values[key])}
              onChange={(e) => set(key, e.target.value)}
            />
          );
        }
        return (
          <div key={key} className="grid gap-1.5">
            {p.ui === "participations" ? (
              <>
                <span className="text-sm font-medium">{label}</span>
                {control}
                {p.description && <p className="text-xs text-muted-foreground">{p.description}</p>}
              </>
            ) : (
              <Field label={label} hint={p.description}>
                {control}
              </Field>
            )}
            {error && <FieldError>{error}</FieldError>}
          </div>
        );
      })}
    </div>
  );
}

function FieldError({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="text-sm text-destructive">
      {children}
    </p>
  );
}

/** Pulls "field: message" problems out of a zod error body so each can sit under its field. */
export function fieldErrors(e: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const issues = (
    e instanceof ApiError ? (e.body as { message?: unknown } | undefined)?.message : undefined
  ) as unknown;
  if (!Array.isArray(issues)) return out;
  for (const i of issues as { path?: unknown[]; message?: string }[]) {
    const key = String(i.path?.[0] ?? "");
    if (key && i.message && !out[key]) out[key] = i.message;
  }
  return out;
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

/** Choose people from this event, in order. */
function ParticipantPicker({
  eventId,
  roles,
  value,
  onChange,
}: {
  eventId: string;
  roles?: string[];
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const { data: parts } = useApi<Participation[]>(`/events/${eventId}/participations`);
  const { data: profiles } = useApi<Profile[]>("/profiles");
  if (!parts || !profiles) return <p className="text-sm text-muted-foreground">Loading participants…</p>;

  const nameOf = (p: Participation) => profiles.find((x) => x.id === p.profileId)?.displayName ?? "Unnamed";
  const byId = new Map(parts.map((p) => [p.id, p]));
  const eligible = parts.filter((p) => !roles || roles.includes(p.role));
  const available = eligible.filter((p) => !value.includes(p.id));

  const move = (i: number, d: -1 | 1) => {
    const next = [...value];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };

  return (
    <div className="grid gap-3">
      {value.length > 0 && (
        <ol className="divide-y rounded-lg border text-sm">
          {value.map((id, i) => {
            const p = byId.get(id);
            return (
              <li key={id} className="flex items-center gap-2 px-3 py-2">
                <span className="w-5 text-muted-foreground tabular-nums">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate font-medium">{p ? nameOf(p) : "Not in this event"}</span>
                {p && <Badge variant="secondary">{p.role.replace("_", " ")}</Badge>}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Move up"
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                >
                  <ArrowUpIcon />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Move down"
                  disabled={i === value.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDownIcon />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${p ? nameOf(p) : "participant"}`}
                  onClick={() => onChange(value.filter((v) => v !== id))}
                >
                  <XIcon />
                </Button>
              </li>
            );
          })}
        </ol>
      )}
      {available.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {available.map((p) => (
            <Button key={p.id} type="button" variant="outline" size="sm" onClick={() => onChange([...value, p.id])}>
              <PlusIcon /> {nameOf(p)}
            </Button>
          ))}
        </div>
      ) : (
        value.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No one to pick yet. Add participants to this event in the Listings tab first.
          </p>
        )
      )}
    </div>
  );
}
