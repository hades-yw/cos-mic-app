"use client";

import { CalendarDays, LogOut, ScanLine, Settings } from "lucide-react";
import { BottomNav } from "@/components/BottomNav";
import { NAV_CLEARANCE } from "@/lib/nav";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Separator } from "@/components/ui/separator";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  adminOrganizers,
  type Me,
  MeContext,
  OrganizerContext,
  signOut,
  useOrganizerSwitch,
  useRequireMe,
} from "@/lib/session";

/** Wraps every staff page: requires a session, then provides the sidebar shell. */
export function StaffLayout({ children }: { children: ReactNode }) {
  const { me, error } = useRequireMe();
  const [organizerId, setOrganizerId] = useState("");

  if (error) {
    return <p className="p-6 text-sm text-destructive">Couldn&apos;t reach the server. Try again shortly.</p>;
  }
  if (!me) {
    return (
      <div className="space-y-3 p-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-32 w-full max-w-xl" />
      </div>
    );
  }

  return (
    <MeContext.Provider value={me}>
      <OrganizerContext.Provider value={{ organizerId, setOrganizerId }}>
        <SidebarProvider>
          <AppSidebar me={me} />
          <SidebarInset>
            <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b bg-background/90 px-4 pt-[env(safe-area-inset-top)] backdrop-blur">
              <SidebarTrigger aria-label="Toggle menu" />
              <Separator orientation="vertical" className="h-5" />
              <span className="text-sm text-muted-foreground">
                {me.organizers.length > 0 ? me.organizers[0].name : "Cos-Mic"}
              </span>
            </header>
            <div className={`flex-1 p-4 md:p-6 ${NAV_CLEARANCE}`}>
              <div className="mx-auto w-full max-w-4xl">
                {me.organizers.length === 0 ? (
                  <p className="rounded-xl border p-4 text-sm">
                    You&apos;re signed in, but you aren&apos;t on any organizer&apos;s team yet. Ask an
                    organizer admin to add {me.user?.email}.
                  </p>
                ) : (
                  children
                )}
              </div>
            </div>
            <StaffTabs me={me} />
          </SidebarInset>
        </SidebarProvider>
      </OrganizerContext.Provider>
    </MeContext.Provider>
  );
}

/** Phone tab bar for staff; the sidebar (menu button) still holds sign-out and the organizer switch. */
function StaffTabs({ me }: { me: Me }) {
  const pathname = usePathname();
  const isAdmin = adminOrganizers(me).length > 0;
  if (me.organizers.length === 0) return null;
  return (
    <BottomNav
      items={[
        ...(isAdmin
          ? [
              {
                href: "/admin",
                label: "Events",
                icon: CalendarDays,
                active: pathname.startsWith("/admin") && !pathname.startsWith("/admin/settings"),
              },
              {
                href: "/admin/settings",
                label: "Settings",
                icon: Settings,
                active: pathname.startsWith("/admin/settings"),
              },
            ]
          : []),
        { href: "/scan", label: "Scan", icon: ScanLine, active: pathname.startsWith("/scan") },
      ]}
    />
  );
}

function AppSidebar({ me }: { me: Me }) {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const { organizerId, setOrganizerId } = useOrganizerSwitch();
  const admin = adminOrganizers(me);
  const isAdmin = admin.length > 0;

  async function logout() {
    await signOut().catch(() => {});
    // Full page load so no page keeps a stale signed-in state in memory.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/login");
  }

  const items = [
    ...(isAdmin
      ? [
          {
            href: "/admin",
            label: "Events",
            icon: CalendarDays,
            active: pathname.startsWith("/admin") && !pathname.startsWith("/admin/settings"),
          },
          {
            href: "/admin/settings",
            label: "Team & payments",
            icon: Settings,
            active: pathname.startsWith("/admin/settings"),
          },
        ]
      : []),
    { href: "/scan", label: "Scan", icon: ScanLine, active: pathname.startsWith("/scan") },
  ];

  return (
    <Sidebar>
      <SidebarHeader className="gap-3 p-4">
        <Link href="/" className="text-lg font-bold tracking-tight text-sidebar-primary">
          Cos-Mic
        </Link>
        {admin.length > 1 && (
          <NativeSelect
            className="w-full"
            aria-label="Organizer"
            value={organizerId || admin[0].id}
            onChange={(e) => setOrganizerId(e.target.value)}
          >
            {admin.map((o) => (
              <NativeSelectOption key={o.id} value={o.id}>
                {o.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        )}
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>{isAdmin ? "Menu" : "Event day"}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {items.map((item) => (
                <SidebarMenuItem key={item.href}>
                  <SidebarMenuButton
                    isActive={item.active}
                    render={<Link href={item.href} onClick={() => setOpenMobile(false)} />}
                  >
                    <item.icon />
                    <span>{item.label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="gap-2 p-4">
        <p className="truncate text-xs text-muted-foreground">{me.user?.email}</p>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton onClick={logout}>
              <LogOut />
              <span>Sign out</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
