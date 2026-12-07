import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Cart } from "@/components/Cart";
import Link from "next/link";
import { ApiError, api, type EventModuleRow, type EventSummary, type Listing } from "@/lib/api";
import { DateRange } from "@/components/DateRange";
import { T } from "@/lib/i18n";

export default function EventPage({ params }: PageProps<"/events/[id]">) {
  return (
    <Suspense
      fallback={
        <p className="text-sm text-muted-foreground">
          <T id="event.loading" />
        </p>
      }
    >
      {params.then(({ id }) => (
        <EventDetail id={id} />
      ))}
    </Suspense>
  );
}

async function EventDetail({ id }: { id: string }) {
  let event: EventSummary;
  let listings: Listing[];
  let modules: EventModuleRow[];
  try {
    [event, listings, modules] = await Promise.all([
      api<EventSummary>(`/events/${id}`),
      api<Listing[]>(`/events/${id}/listings`),
      // Optional extras must never take the page down.
      api<EventModuleRow[]>(`/events/${id}/modules`).catch(() => []),
    ]);
  } catch (e) {
    // A malformed id is a 400 from the API; both mean there is no such event page.
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  // Drafts are not public even though the API will return them by id.
  if (event.status === "draft") notFound();

  const open = event.status === "published" || event.status === "live";

  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight">{event.name}</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        <DateRange start={event.dateStart} end={event.dateEnd} />
        {event.venue ? ` · ${event.venue}` : ""}
      </p>

      {modules.some((m) => m.moduleKey === "stamp-rally" && m.enabled) && (
        <Link
          href={`/events/${event.id}/stamps`}
          className="mt-4 block rounded-xl border border-primary/40 bg-primary/5 p-4 font-medium transition hover:border-primary"
        >
          <T id="event.stampLink" />
        </Link>
      )}

      {!open ? (
        <p className="mt-6 rounded-xl border bg-card p-4 text-sm text-card-foreground">
          <T id={event.status === "cancelled" ? "event.cancelled" : "event.closed"} />
        </p>
      ) : listings.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">
          <T id="event.nothing" />
        </p>
      ) : (
        <Cart eventId={event.id} currency={event.currency} listings={listings} />
      )}
    </div>
  );
}
