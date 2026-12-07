"use client";

import { intlLocale, useLocale } from "@/lib/i18n";

/** A calendar-page style tile (day over month) for an event's start date. */
export function DateTile({ iso }: { iso: string }) {
  const locale = intlLocale(useLocale());
  const d = new Date(iso);
  const tz = "Asia/Kuala_Lumpur";
  const day = new Intl.DateTimeFormat(locale, { day: "numeric", timeZone: tz }).format(d);
  const month = new Intl.DateTimeFormat(locale, { month: "short", timeZone: tz }).format(d);
  return (
    <div className="flex size-14 shrink-0 flex-col items-center justify-center rounded-xl bg-primary/10 text-primary">
      <span className="text-xl leading-none font-bold tabular-nums">{day}</span>
      <span className="mt-1 text-[11px] leading-none font-semibold uppercase">{month}</span>
    </div>
  );
}
