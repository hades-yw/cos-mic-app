import { Suspense } from "react";
import { T } from "@/lib/i18n";
import { StampCard } from "@/components/StampCard";

export const metadata = { title: "Your stamp card" };

export default function StampCardPage({ params }: PageProps<"/events/[id]/stamps/[token]">) {
  return (
    <Suspense
      fallback={
        <p className="text-sm opacity-60">
          <T id="stamps.loading" />
        </p>
      }
    >
      {params.then(({ id, token }) => (
        <StampCard eventId={id} token={token} />
      ))}
    </Suspense>
  );
}
