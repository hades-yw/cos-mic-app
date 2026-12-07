"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, api, type EventSummary } from "@/lib/api";
import { LanguageToggle, useT, type Translate } from "@/lib/i18n";
import { useApi, useMe } from "@/lib/session";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Field, PageHeader } from "@/components/staff/parts";
import {
  canVerifyOffline,
  loadQueue,
  loadSet,
  saveQueue,
  saveSet,
  scanOffline,
  type LocalVerdict,
  type OfflineSet,
  type SyncResult,
} from "@/lib/offline";

interface Redeemed {
  kind: string;
  payload: { name?: string; qty?: number };
}

interface ScanResult {
  id: number;
  ok: boolean;
  title: string;
  detail: string;
  at: Date;
}

/** Same code seen again within this window is ignored (camera sees it every frame). */
const REPEAT_MS = 3000;

function describeResult(t: Translate, kind: string, payload: Redeemed["payload"]) {
  const what = payload.name ?? "Item";
  if (kind === "entry_ticket") return { title: t("scan.entryOk"), detail: what };
  if (kind === "meet_greet_pass") return { title: t("scan.mgOk"), detail: what };
  const qty = payload.qty && payload.qty > 1 ? ` × ${payload.qty}` : "";
  return { title: t("scan.handOver"), detail: `${what}${qty}` };
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-MY", { hour: "2-digit", minute: "2-digit" });

function failure(t: Translate, e: unknown): { title: string; detail: string } {
  if (e instanceof ApiError) {
    if (e.status === 404) return { title: t("scan.unknown"), detail: t("scan.unknownDetail") };
    if (e.status === 403) return { title: t("scan.notAllowed"), detail: t("scan.otherOrganizer") };
    if (e.status === 409) {
      if (e.message.includes("different event")) {
        return { title: t("scan.wrongEvent"), detail: t("scan.wrongEventDetail") };
      }
      // A refunded order's codes are voided; don't call those "already used".
      if (e.message.startsWith("Code is void")) {
        return { title: t("scan.cancelled"), detail: t("scan.cancelledDetail") };
      }
      const at = e.message.match(/redeemed (\d{4}-\d{2}-\d{2}T[\d:.]+Z)/)?.[1];
      return {
        title: t("scan.used"),
        detail: at ? t("scan.usedAt", { time: clock(at) }) : t("scan.usedDetail"),
      };
    }
  }
  return { title: t("scan.netTitle"), detail: t("scan.netDetail") };
}

function offlineFailure(t: Translate, v: Extract<LocalVerdict, { ok: false }>): { title: string; detail: string } {
  switch (v.reason) {
    case "used":
      return {
        title: t("scan.used"),
        detail: v.item?.redeemedAt ? t("scan.usedAt", { time: clock(v.item.redeemedAt) }) : t("scan.usedDetail"),
      };
    case "void":
      return { title: t("scan.cancelled"), detail: t("scan.cancelledDetail") };
    case "not_downloaded":
      return { title: t("scan.notInList"), detail: t("scan.notInListDetail") };
    default:
      return { title: t("scan.fake"), detail: t("scan.fakeDetail") };
  }
}

interface StampResult {
  station: string;
  count: number;
  required: number;
  completed: boolean;
}

function stampFailure(t: Translate, e: unknown): { title: string; detail: string } {
  if (e instanceof ApiError) {
    if (e.status === 404) return { title: t("scan.unknownCard"), detail: t("scan.unknownCardDetail") };
    if (e.status === 403) return { title: t("scan.notAllowed"), detail: t("scan.cardOtherOrganizer") };
    if (e.status === 400) return { title: t("scan.wrongStation"), detail: e.message };
    if (e.status === 409) {
      if (e.message.startsWith("Already stamped")) {
        return { title: t("scan.alreadyStamped"), detail: t("scan.alreadyStampedDetail") };
      }
      if (e.message.includes("already complete")) {
        return { title: t("scan.cardComplete"), detail: t("scan.cardCompleteDetail") };
      }
      if (e.message.startsWith("Wrong order")) {
        return { title: t("scan.wrongOrder"), detail: e.message.replace("Wrong order. ", "") };
      }
      return { title: t("scan.cantStamp"), detail: e.message };
    }
  }
  return { title: t("scan.netTitle"), detail: t("scan.netDetail") };
}

export function Scanner() {
  const t = useT();
  const me = useMe();
  // gate/booth/admin/owner can all scan; pick the organizer if there are several.
  const [organizerId, setOrganizerId] = useState(me.organizers[0].id);
  const { data: events } = useApi<EventSummary[]>(`/organizers/${organizerId}/events`);
  const [eventId, setEventId] = useState("");
  const [results, setResults] = useState<ScanResult[]>([]);
  const [manual, setManual] = useState("");
  const seq = useRef(0);
  const lastSeen = useRef<{ code: string; at: number }>({ code: "", at: 0 });

  const active = events?.filter((e) => e.status !== "draft" && e.status !== "closed") ?? [];
  const selected = eventId || active[0]?.id || "";

  // Present only when the stamp rally module is on for this event.
  const { data: stations } = useApi<{ participationId: string; name: string }[]>(
    selected ? `/events/${selected}/m/stamp-rally/stations` : null,
  );
  const [stationId, setStationId] = useState("");
  const station = stations?.find((s) => s.participationId === stationId);

  // Offline gate scanning: the downloaded set, the scans waiting to upload, and conflicts found on sync.
  const [offlineSet, setOfflineSet] = useState<OfflineSet | null>(null);
  const [queued, setQueued] = useState(0);
  const [offlineMode, setOfflineMode] = useState(false);
  const [conflicts, setConflicts] = useState<SyncResult[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [offlineNote, setOfflineNote] = useState<string>();

  useEffect(() => {
    if (!selected) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOfflineSet(loadSet(selected));
    setQueued(loadQueue(selected).length);
    setConflicts([]);
  }, [selected]);

  async function downloadSet() {
    setOfflineNote(undefined);
    try {
      // Upload anything pending first so the fresh download reflects it.
      await sync();
      const set = await api<OfflineSet>(`/events/${selected}/redeemables/offline-set`);
      if (!saveSet(set)) return setOfflineNote(t("scan.noRoom"));
      setOfflineSet(set);
      setOfflineNote(t("scan.downloaded", { n: set.items.length }));
    } catch {
      setOfflineNote(t("scan.downloadErr"));
    }
  }

  async function sync() {
    const queue = loadQueue(selected);
    if (!selected || queue.length === 0) return;
    setSyncing(true);
    try {
      const results = await api<SyncResult[]>(`/events/${selected}/redeemables/sync`, {
        method: "POST",
        body: JSON.stringify({ scans: queue }),
      });
      saveQueue(selected, []);
      setQueued(0);
      setConflicts(results.filter((r) => r.result !== "accepted"));
    } catch {
      // Still offline: the scans stay queued.
    }
    setSyncing(false);
  }

  // Upload automatically when the connection comes back.
  const syncRef = useRef(sync);
  useEffect(() => {
    syncRef.current = sync;
  });
  useEffect(() => {
    const onOnline = () => void syncRef.current();
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);

  async function redeemLocally(code: string): Promise<Omit<ScanResult, "id" | "at">> {
    const set = loadSet(selected);
    if (!set)
      return {
        ok: false,
        title: t("scan.offlineTitleShort"),
        detail: t("scan.noList"),
      };
    const v = await scanOffline(set, code);
    setOfflineSet(set);
    setQueued(loadQueue(selected).length);
    if (!v.ok) return { ok: false, ...offlineFailure(t, v) };
    const done = describeResult(t, v.item.kind, { name: v.item.name, qty: v.item.qty });
    return { ok: true, title: done.title, detail: `${done.detail} ${t("scan.offlineSuffix")}` };
  }

  async function redeem(raw: string) {
    const code = raw.trim();
    if (!code || !selected) return;
    const now = Date.now();
    if (lastSeen.current.code === code && now - lastSeen.current.at < REPEAT_MS) return;
    lastSeen.current = { code, at: now };

    let r: Omit<ScanResult, "id" | "at">;
    if (code.startsWith("stamp:")) {
      // A stamp card, not a ticket: stamp it at the station this device is set to.
      if (!station) {
        r = {
          ok: false,
          title: t("scan.pickStation"),
          detail: t("scan.pickStationDetail"),
        };
      } else {
        try {
          const res = await api<StampResult>(`/events/${selected}/m/stamp-rally/stamps`, {
            method: "POST",
            body: JSON.stringify({
              cardToken: code.slice("stamp:".length),
              stationParticipationId: station.participationId,
            }),
          });
          r = res.completed
            ? {
                ok: true,
                title: t("scan.rallyDone"),
                detail: t("scan.rallyDoneDetail"),
              }
            : {
                ok: true,
                title: t("scan.stamped", { count: res.count, required: res.required }),
                detail: res.station,
              };
        } catch (e) {
          r = { ok: false, ...stampFailure(t, e) };
        }
      }
      navigator.vibrate?.(r.ok ? 80 : [120, 60, 120]);
      setResults((prev) => [{ id: ++seq.current, at: new Date(), ...r }, ...prev].slice(0, 15));
      return;
    }
    if (offlineMode) {
      r = await redeemLocally(code);
    } else {
      try {
        const row = await api<Redeemed>(`/redeemables/${encodeURIComponent(code)}/redeem`, {
          method: "POST",
          body: JSON.stringify({ eventId: selected }),
        });
        r = { ok: true, ...describeResult(t, row.kind, row.payload) };
      } catch (e) {
        // No response at all means no network: fall back to the downloaded list if there is one.
        r = !(e instanceof ApiError) && loadSet(selected) ? await redeemLocally(code) : { ok: false, ...failure(t, e) };
      }
    }
    navigator.vibrate?.(r.ok ? 80 : [120, 60, 120]);
    setResults((prev) => [{ id: ++seq.current, at: new Date(), ...r }, ...prev].slice(0, 15));
  }

  const latest = results[0];
  return (
    <div className="mx-auto w-full max-w-md space-y-4">
      <div className="flex justify-end">
        <LanguageToggle />
      </div>
      <PageHeader title={t("scan.title")} description={t("scan.desc")} />

      <Card size="sm">
        <CardContent className="grid gap-3">
          {me.organizers.length > 1 && (
            <Field label={t("scan.organizer")}>
              <NativeSelect
                className="w-full"
                value={organizerId}
                onChange={(e) => {
                  setOrganizerId(e.target.value);
                  setEventId("");
                }}
              >
                {me.organizers.map((o) => (
                  <NativeSelectOption key={o.id} value={o.id}>
                    {o.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          )}

          {events && active.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("scan.noEvents")}</p>
          ) : (
            <Field label={t("scan.event")}>
              <NativeSelect className="w-full" value={selected} onChange={(e) => setEventId(e.target.value)}>
                {active.map((e) => (
                  <NativeSelectOption key={e.id} value={e.id}>
                    {e.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          )}

          {stations && stations.length > 0 && (
            <Field label={t("scan.station")}>
              <NativeSelect className="w-full" value={stationId} onChange={(e) => setStationId(e.target.value)}>
                <NativeSelectOption value="">{t("scan.stationNone")}</NativeSelectOption>
                {stations.map((s) => (
                  <NativeSelectOption key={s.participationId} value={s.participationId}>
                    {s.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          )}

          {selected && canVerifyOffline() && (
            <div className="grid gap-2 rounded-lg border p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{t("scan.offlineTitle")}</span>
                <label className="flex items-center gap-2 text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={offlineMode}
                    disabled={!offlineSet}
                    onChange={(e) => setOfflineMode(e.target.checked)}
                  />
                  {t("scan.useOffline")}
                </label>
              </div>
              <p className="text-muted-foreground">
                {offlineSet
                  ? t("scan.offlineHave", { n: offlineSet.items.length, time: clock(offlineSet.generatedAt), queued })
                  : t("scan.offlineNone")}
              </p>
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="outline" onClick={downloadSet}>
                  {offlineSet ? t("scan.refresh") : t("scan.download")}
                </Button>
                {queued > 0 && (
                  <Button type="button" size="sm" variant="outline" disabled={syncing} onClick={sync}>
                    {syncing ? t("scan.uploading") : t("scan.upload")}
                  </Button>
                )}
              </div>
              {offlineNote && <p className="text-muted-foreground">{offlineNote}</p>}
              {conflicts.length > 0 && (
                <div role="alert" className="rounded-md bg-destructive/10 p-2 text-destructive">
                  <p className="font-medium">{t("scan.conflicts", { n: conflicts.length })}</p>
                  <ul className="mt-1 list-disc pl-4">
                    {conflicts.map((c) => (
                      <li key={c.code}>
                        {c.result === "already_redeemed"
                          ? t("scan.conflictTwice", {
                              time: c.firstScannedAt ? clock(c.firstScannedAt) : t("scan.conflictEarlier"),
                            })
                          : c.result === "void"
                            ? t("scan.conflictVoid")
                            : t("scan.conflictUnknown")}{" "}
                        <span className="font-mono text-xs">{c.code.slice(0, 8)}…</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {selected && (
        <>
          {latest && (
            <div
              role="status"
              aria-live="assertive"
              className={`rounded-2xl p-6 text-center ${
                latest.ok ? "bg-green-600 text-white" : "bg-red-600 text-white"
              }`}
            >
              <p className="text-3xl font-extrabold">{latest.title}</p>
              <p className="mt-1 text-lg">{latest.detail}</p>
            </div>
          )}

          <Camera onCode={redeem} />

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void redeem(manual);
              setManual("");
            }}
            className="flex gap-2"
          >
            <Input
              value={manual}
              onChange={(e) => setManual(e.target.value)}
              placeholder={t("scan.codePlaceholder")}
              aria-label={t("scan.code")}
              autoComplete="off"
              className="h-9"
            />
            <Button type="submit" size="lg">
              {t("scan.check")}
            </Button>
          </form>

          {results.length > 1 && (
            <section>
              <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {t("scan.recent")}
              </h2>
              <ul className="mt-2 divide-y rounded-lg border text-sm">
                {results.slice(1).map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span
                      className={
                        r.ok ? "font-medium text-green-700 dark:text-green-400" : "font-medium text-destructive"
                      }
                    >
                      {r.title}
                    </span>
                    <span className="truncate text-muted-foreground">{r.detail}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground/70">
                      {r.at.toLocaleTimeString("en-MY", {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

/** Live camera feed that reports each QR it reads. Needs HTTPS (or localhost). */
function Camera({ onCode }: { onCode: (code: string) => void }) {
  const t = useT();
  const video = useRef<HTMLVideoElement>(null);
  const handler = useRef(onCode);
  const [state, setState] = useState<"starting" | "on" | "off" | "denied">("starting");

  useEffect(() => {
    handler.current = onCode;
  }, [onCode]);

  useEffect(() => {
    let cancelled = false;
    let stop: (() => void) | undefined;
    (async () => {
      try {
        const { default: QrScanner } = await import("qr-scanner");
        if (cancelled || !video.current) return;
        if (!(await QrScanner.hasCamera())) {
          setState("off");
          return;
        }
        const scanner = new QrScanner(video.current, (r) => handler.current(r.data), {
          preferredCamera: "environment",
          highlightScanRegion: true,
          maxScansPerSecond: 5,
          returnDetailedScanResult: true,
        });
        stop = () => scanner.destroy();
        await scanner.start();
        if (!cancelled) setState("on");
      } catch {
        if (!cancelled) setState("denied");
      }
    })();
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  return (
    <div className="overflow-hidden rounded-2xl bg-black">
      <video ref={video} muted playsInline className="aspect-[4/3] w-full object-cover" />
      {state !== "on" && (
        <p className="px-4 py-3 text-center text-sm text-white/80">
          {state === "starting" && t("scan.camStarting")}
          {state === "off" && t("scan.camOff")}
          {state === "denied" && t("scan.camDenied")}
        </p>
      )}
    </div>
  );
}
