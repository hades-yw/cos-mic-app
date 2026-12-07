import { Suspense } from "react";
import { T } from "@/lib/i18n";
import { OrderView } from "@/components/OrderView";

export const metadata = { title: "Your order" };

export default function OrderPage({ params }: PageProps<"/orders/[id]">) {
  return (
    <Suspense
      fallback={
        <p className="text-sm opacity-60">
          <T id="order.loading" />
        </p>
      }
    >
      {params.then(({ id }) => (
        <OrderView id={id} />
      ))}
    </Suspense>
  );
}
