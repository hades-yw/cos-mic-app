import { CalendarDaysIcon, ChevronRightIcon, MapPinIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type EventSummary } from "@/lib/api";
import { DateRange } from "@/components/DateRange";
import { DateTile } from "@/components/DateTile";
import { T, type MessageKey } from "@/lib/i18n";

export default function Home() {
  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight">
        <T id="home.title" />
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        <T id="home.subtitle" />
      </p>
      <Suspense
        fallback={
          <div className="mt-6 space-y-3">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        }
      >
        <EventList />
      </Suspense>
    </div>
  );
}

async function EventList() {
  const [upcoming, past] = await Promise.all([
    api<EventSummary[]>("/events?filter=upcoming"),
    api<EventSummary[]>("/events?filter=past"),
  ]);

  return (
    <>
      <Section title="home.upcoming" events={upcoming} empty="home.empty" />
      {past.length > 0 && <Section title="home.past" events={past} />}
    </>
  );
}

function Section({ title, events, empty }: { title: MessageKey; events: EventSummary[]; empty?: MessageKey }) {
  return (
    <section className="mt-6">
      <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        <T id={title} />
      </h2>
      {events.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">{empty && <T id={empty} />}</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {events.map((e) => (
            <li key={e.id}>
              <Link href={`/events/${e.id}`} className="block">
                <Card className="transition hover:ring-primary/60 active:bg-muted/50">
                  <CardContent className="flex items-center gap-3">
                    <DateTile iso={e.dateStart} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-base font-semibold">{e.name}</p>
                      <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
                        <CalendarDaysIcon className="size-3.5 shrink-0" />
                        <span className="truncate">
                          <DateRange start={e.dateStart} end={e.dateEnd} />
                        </span>
                      </p>
                      {e.venue && (
                        <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted-foreground">
                          <MapPinIcon className="size-3.5 shrink-0" /> <span className="truncate">{e.venue}</span>
                        </p>
                      )}
                    </div>
                    <ChevronRightIcon className="size-5 shrink-0 text-muted-foreground" />
                  </CardContent>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
