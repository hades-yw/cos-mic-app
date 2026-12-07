"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { en, type MessageKey } from "./en";
import { zh } from "./zh";

export type Locale = "en" | "zh";
export type { MessageKey };

const KEY = "cosmic.lang";
const EVENT = "cosmic:lang";
const messages: Record<Locale, Record<MessageKey, string>> = { en, zh };

function stored(): Locale | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === "en" || v === "zh" ? v : null;
  } catch {
    return null;
  }
}

/** The saved choice, else the browser's language. Chinese in any form counts. */
function current(): Locale {
  return stored() ?? (navigator.language.toLowerCase().startsWith("zh") ? "zh" : "en");
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function setLocale(next: Locale) {
  try {
    localStorage.setItem(KEY, next);
  } catch {}
  window.dispatchEvent(new Event(EVENT));
}

type Vars = Record<string, string | number>;
export type Translate = (key: MessageKey, vars?: Vars) => string;

function translator(locale: Locale): Translate {
  return (key, vars) => {
    const text = messages[locale][key];
    return vars ? text.replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? `{${name}}`)) : text;
  };
}

/**
 * Every component reads the locale through the store itself, not through
 * context. While a component hydrates, React gives it the server value ("en"),
 * so content that streams in after the language switched still matches the HTML.
 */
export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, current, () => "en" as Locale);
}

export function useT(): Translate {
  return translator(useLocale());
}

/** Keeps <html lang> in step with the language. Renders nothing. */
export function LocaleProvider({ children }: { children: ReactNode }) {
  const locale = useLocale();
  useEffect(() => {
    document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
  }, [locale]);
  return <>{children}</>;
}

/** For text inside server components, which can't call hooks. */
export function T({ id, vars }: { id: MessageKey; vars?: Vars }) {
  return <>{useT()(id, vars)}</>;
}

export function LanguageToggle() {
  const locale = useLocale();
  const t = useT();
  return (
    <button
      type="button"
      onClick={() => setLocale(locale === "zh" ? "en" : "zh")}
      className="ml-auto text-sm text-muted-foreground hover:text-foreground"
    >
      {t("lang.switch")}
    </button>
  );
}

/** Intl locale tag for dates. Money stays en-MY so the currency symbol is the same in both languages. */
export const intlLocale = (l: Locale) => (l === "zh" ? "zh-CN" : "en-MY");
