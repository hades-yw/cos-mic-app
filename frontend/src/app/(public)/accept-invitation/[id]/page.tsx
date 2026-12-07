import { Suspense } from "react";
import { AcceptInvitation } from "@/components/AcceptInvitation";

export const metadata = { title: "Join the team" };

export default function AcceptInvitationPage({ params }: PageProps<"/accept-invitation/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm opacity-60">Loading…</p>}>
      {params.then(({ id }) => (
        <AcceptInvitation id={id} />
      ))}
    </Suspense>
  );
}
