"use client";

import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { ApiError, type EventFull, type EventSummaryStats } from "@/lib/api";
import { formatDateRange } from "@/lib/format";
import { useApi, useMe } from "@/lib/session";
import { StatusBadge } from "../staff/parts";
import { BlockedRequests } from "./BlockedRequests";
import { CatalogPanel } from "./CatalogPanel";
import { DuplicateEvent } from "./DuplicateEvent";
import { ModulesPanel } from "./ModulesPanel";
import { OrdersPanel } from "./OrdersPanel";
import { OverviewPanel } from "./OverviewPanel";
import { SalesPanel } from "./SalesPanel";

export function EventAdmin({ id }: { id: string }) {
  const me = useMe();
  const { data: event, error, reload } = useApi<EventFull>(`/events/${id}`);
  const { data: stats, reload: reloadStats } = useApi<EventSummaryStats>(`/events/${id}/summary`);
  const needsRefund = stats?.orders.refund_required?.count ?? 0;
  const stuck = stats?.orders.refunding?.count ?? 0;

  if (error) {
    return (
      <p className="text-sm text-destructive">
        {error instanceof ApiError && error.status === 404 ? "Event not found." : "Couldn't load the event."}
      </p>
    );
  }
  if (!event) return <Skeleton className="h-64 w-full" />;

  const org = me.organizers.find((o) => o.id === event.organizerId);
  if (!org || !["owner", "admin"].includes(org.role)) {
    return <p className="rounded-xl border p-4 text-sm">You don&apos;t have admin access to this event.</p>;
  }

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/admin"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeftIcon className="size-3.5" /> All events
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight">{event.name}</h1>
          <StatusBadge status={event.status} />
        </div>
        <div className="mt-3">
          <DuplicateEvent event={event} />
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          {formatDateRange(event.dateStart, event.dateEnd)}
          {event.venue ? ` · ${event.venue}` : ""}
        </p>
      </div>

      <Tabs defaultValue={new URLSearchParams(window.location.search).get("tab") ?? "details"}>
        <TabsList className="w-full justify-start overflow-x-auto">
          <TabsTrigger value="details" className="flex-none px-3">
            Details
          </TabsTrigger>
          <TabsTrigger value="sales" className="flex-none px-3">
            Sales
          </TabsTrigger>
          <TabsTrigger value="catalog" className="flex-none px-3">
            Listings
          </TabsTrigger>
          <TabsTrigger value="modules" className="flex-none px-3">
            Modules
          </TabsTrigger>
          <TabsTrigger value="orders" className="flex-none px-3">
            Orders
            {needsRefund > 0 && (
              <Badge variant="destructive" className="ml-1.5">
                {needsRefund}
              </Badge>
            )}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="details" className="mt-4">
          <div className="space-y-4">
            <OverviewPanel event={event} paymentConnected={org.paymentConnected} onSaved={reload} />
            <BlockedRequests eventId={event.id} crowdLevel={event.crowdLevel} />
          </div>
        </TabsContent>
        <TabsContent value="sales" className="mt-4">
          <SalesPanel eventId={event.id} currency={event.currency} />
        </TabsContent>
        <TabsContent value="catalog" className="mt-4">
          <CatalogPanel eventId={event.id} currency={event.currency} />
        </TabsContent>
        <TabsContent value="modules" className="mt-4">
          <ModulesPanel eventId={event.id} currency={event.currency} />
        </TabsContent>
        <TabsContent value="orders" className="mt-4">
          <OrdersPanel eventId={event.id} currency={event.currency} needsRefund={needsRefund} stuck={stuck} onChanged={reloadStats} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
