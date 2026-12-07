import { Suspense } from "react";
import { Cart } from "@/components/Cart";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type Store } from "@/lib/api";
import { T } from "@/lib/i18n";

/** The standing merch shop: sold any time, not tied to an event. */
export default function MerchPage() {
  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight">
        <T id="merch.title" />
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        <T id="merch.subtitle" />
      </p>
      <Suspense fallback={<Skeleton className="mt-6 h-40 w-full" />}>
        <Shops />
      </Suspense>
    </div>
  );
}

async function Shops() {
  const shops = (await api<Store[]>("/events/stores")).filter((s) => s.listings.length > 0);
  if (shops.length === 0) {
    return (
      <p className="mt-6 text-sm text-muted-foreground">
        <T id="merch.empty" />
      </p>
    );
  }
  return shops.map(({ store, listings }) => (
    <section key={store.id} className="mt-6">
      {shops.length > 1 && (
        <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{store.name}</h2>
      )}
      <Cart eventId={store.id} currency={store.currency} listings={listings} />
    </section>
  ));
}
