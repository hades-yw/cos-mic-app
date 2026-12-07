import { Suspense } from "react";
import { EventAdmin } from "@/components/admin/EventAdmin";

export const metadata = { title: "Manage event" };

export default function AdminEventPage({ params }: PageProps<"/admin/events/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
      {params.then(({ id }) => (
        <EventAdmin id={id} />
      ))}
    </Suspense>
  );
}
