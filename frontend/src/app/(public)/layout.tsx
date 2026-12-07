import Link from "next/link";
import { Suspense } from "react";
import { AccountMenu } from "@/components/AccountMenu";
import { PublicNav } from "@/components/PublicNav";
import { LanguageToggle } from "@/lib/i18n";
import { NAV_CLEARANCE } from "@/lib/nav";

/** Attendee-facing pages: phone-first column with a bottom tab bar (top links from md up). */
export default function PublicLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <header className="sticky top-0 z-30 border-b bg-background/90 pt-[env(safe-area-inset-top)] backdrop-blur supports-[backdrop-filter]:bg-background/75">
        <div className="mx-auto flex h-12 w-full max-w-3xl items-center px-4">
          <Link href="/" className="text-lg font-bold tracking-tight text-primary">
            Cos-Mic
          </Link>
          <div className="ml-auto flex items-center gap-4">
            {/* Reads the current path, so it streams in after the page shell. */}
            <Suspense fallback={null}>
              <div className="hidden md:block">
                <AccountMenu />
              </div>
            </Suspense>
            <LanguageToggle />
          </div>
        </div>
      </header>
      <main className={`mx-auto w-full max-w-3xl flex-1 px-4 pt-5 ${NAV_CLEARANCE}`}>{children}</main>
      <Suspense fallback={null}>
        <PublicNav />
      </Suspense>
    </>
  );
}
