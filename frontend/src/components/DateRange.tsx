"use client";

import { formatDateRange } from "@/lib/format";
import { intlLocale, useLocale } from "@/lib/i18n";

/** A date range in the reader's language. For server components, which don't know it. */
export function DateRange({ start, end }: { start: string; end: string }) {
  return <>{formatDateRange(start, end, intlLocale(useLocale()))}</>;
}
