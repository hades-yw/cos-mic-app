"use client";

import { CalendarDays, LogIn, LogOut, ScanLine, ShoppingBag, Ticket, UserPlus, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { BottomNav } from "@/components/BottomNav";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { LanguageToggle, useT } from "@/lib/i18n";
import { type Me, signOut, useApi } from "@/lib/session";

/** Attendee tab bar for phones: Events, Merch, My orders, Account (opens a sheet). */
export function PublicNav() {
  const t = useT();
  const path = usePathname();
  const { data: me } = useApi<Me>("/me");
  const [open, setOpen] = useState(false);
  const next = encodeURIComponent(path);

  return (
    <>
      <BottomNav
        items={[
          { label: t("nav.events"), icon: CalendarDays, href: "/", active: path === "/" || path.startsWith("/events") },
          { label: t("nav.merch"), icon: ShoppingBag, href: "/merch", active: path.startsWith("/merch") },
          { label: t("nav.myOrders"), icon: Ticket, href: "/orders", active: path.startsWith("/orders") },
          { label: t("nav.account"), icon: UserRound, onClick: () => setOpen(true), active: open },
        ]}
      />
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="rounded-t-2xl pb-[env(safe-area-inset-bottom)]">
          <SheetHeader>
            <SheetTitle>{me?.user ? t("nav.account") : t("nav.welcome")}</SheetTitle>
            <SheetDescription>{me?.user ? me.user.email : t("nav.welcomeDesc")}</SheetDescription>
          </SheetHeader>
          <div className="grid gap-2 px-4 pb-4">
            {me?.user ? (
              <>
                {me.organizers.length > 0 && (
                  <Link
                    href="/admin"
                    onClick={() => setOpen(false)}
                    className={buttonVariants({ variant: "outline", className: "h-11 justify-start" })}
                  >
                    <ScanLine /> {t("nav.staff")}
                  </Link>
                )}
                <Button
                  variant="outline"
                  className="h-11 justify-start"
                  onClick={async () => {
                    await signOut().catch(() => {});
                    // A full load, so nothing keeps showing the signed-in state.
                    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                    window.location.assign("/");
                  }}
                >
                  <LogOut /> {t("nav.signOut")}
                </Button>
              </>
            ) : (
              <>
                <a href={`/login?next=${next}`} className={buttonVariants({ className: "h-11" })}>
                  <LogIn /> {t("nav.signIn")}
                </a>
                <a href={`/signup?next=${next}`} className={buttonVariants({ variant: "outline", className: "h-11" })}>
                  <UserPlus /> {t("cart.createAccount")}
                </a>
              </>
            )}
            <div className="flex items-center justify-between pt-2 text-sm text-muted-foreground">
              <span>{t("nav.language")}</span>
              <LanguageToggle />
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
