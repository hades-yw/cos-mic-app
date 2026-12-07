"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useT } from "@/lib/i18n";
import { type Me, signOut, useApi } from "@/lib/session";

/** Who is signed in, with the links an attendee needs. Sits in the public header. */
export function AccountMenu() {
  const t = useT();
  const path = usePathname();
  const { data: me } = useApi<Me>("/me");
  if (!me) return null;

  if (!me.user) {
    return (
      <a href={`/login?next=${encodeURIComponent(path)}`} className="text-sm font-medium text-primary hover:underline">
        {t("nav.signIn")}
      </a>
    );
  }
  return (
    <nav className="flex items-center gap-3 text-sm">
      <Link href="/orders" className="font-medium text-primary hover:underline">
        {t("nav.myOrders")}
      </Link>
      {me.organizers.length > 0 && (
        <Link href="/admin" className="text-muted-foreground hover:text-foreground">
          {t("nav.staff")}
        </Link>
      )}
      <button
        type="button"
        className="text-muted-foreground hover:text-foreground"
        onClick={async () => {
          await signOut().catch(() => {});
          // A full load, so nothing keeps showing the signed-in state.
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          window.location.assign("/");
        }}
      >
        {t("nav.signOut")}
      </button>
    </nav>
  );
}
