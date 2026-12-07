import { Suspense } from "react";
import { T } from "@/lib/i18n";
import { StampJoin } from "@/components/StampJoin";

export const metadata = { title: "Stamp rally" };

export default function StampsPage({ params }: PageProps<"/events/[id]/stamps">) {
  return (
    <Suspense
      fallback={
        <p className="text-sm opacity-60">
          <T id="stamps.loading" />
        </p>
      }
    >
      {params.then(({ id }) => (
        <StampJoin eventId={id} />
      ))}
    </Suspense>
  );
}
