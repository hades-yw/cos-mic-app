/** Money arrives as integer minor units (sen / cents). */
export function formatMoney(minor: number, currency: string): string {
  return new Intl.NumberFormat('en-MY', { style: 'currency', currency }).format(
    minor / 100,
  );
}

export function formatDateRange(start: string, end: string, locale = 'en-MY'): string {
  const opts: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kuala_Lumpur',
  };
  const f = new Intl.DateTimeFormat(locale, opts);
  const a = f.format(new Date(start));
  const b = f.format(new Date(end));
  return a === b ? a : `${a} – ${b}`;
}

/** "30" or "30.50" -> 3000 / 3050 minor units; NaN if not a valid amount. */
export function parseMoney(input: string): number {
  const v = input.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return NaN;
  return Math.round(Number(v) * 100);
}

/** 3050 -> "30.50" for editing in a text field. */
export function toMajor(minor: number): string {
  return (minor / 100).toFixed(2);
}

/** "Sat 5 Dec, 2:00–2:15 pm" in the event timezone (UTC+8 across MY, SG and China). */
export function formatSlotTime(startIso: string, endIso: string): string {
  const tz = "Asia/Kuala_Lumpur";
  const start = new Date(startIso);
  const end = new Date(endIso);
  const day = new Intl.DateTimeFormat("en-MY", { weekday: "short", day: "numeric", month: "short", timeZone: tz }).format(start);
  const clock = (d: Date) =>
    new Intl.DateTimeFormat("en-MY", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: tz }).format(d);
  return `${day}, ${clock(start)} – ${clock(end)}`;
}
