"use client";

import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { cn } from "cn";

export interface NavItem {
  label: string;
  icon: LucideIcon;
  active: boolean;
  /** A link, or omit and pass `onClick` for a button (e.g. opens a sheet). */
  href?: string;
  onClick?: () => void;
}

/** Thumb-reach tab bar fixed to the bottom of the screen on phones; hidden from md up. */
export function BottomNav({ items, className }: { items: NavItem[]; className?: string }) {
  return (
    <nav
      aria-label="Main"
      className={cn(
        "fixed inset-x-0 bottom-0 z-40 border-t bg-background/90 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-background/75 md:hidden",
        className,
      )}
    >
      <ul className="mx-auto flex max-w-md">
        {items.map((item) => {
          const inner = (
            <>
              <span
                className={cn(
                  "flex h-7 w-14 items-center justify-center rounded-full transition-colors",
                  item.active && "bg-primary/12",
                )}
              >
                <item.icon className="size-5" strokeWidth={item.active ? 2.4 : 2} />
              </span>
              <span className="text-[11px] leading-none font-medium">{item.label}</span>
            </>
          );
          const cls = cn(
            "flex h-16 w-full flex-col items-center justify-center gap-1 transition-colors active:opacity-70",
            item.active ? "text-primary" : "text-muted-foreground",
          );
          return (
            <li key={item.label} className="min-w-0 flex-1">
              {item.href ? (
                <Link href={item.href} className={cls} aria-current={item.active ? "page" : undefined}>
                  {inner}
                </Link>
              ) : (
                <button type="button" onClick={item.onClick} className={cls}>
                  {inner}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
