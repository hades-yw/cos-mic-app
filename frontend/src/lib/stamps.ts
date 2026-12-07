import { api } from "./api";

/** Opens (or reuses) the signed-in account's stamp card. Order-scope rallies need the paid order. */
export async function openStampCard(eventId: string, orderId?: string): Promise<string> {
  const { token } = await api<{ token: string }>(`/events/${eventId}/m/stamp-rally/cards`, {
    method: "POST",
    body: JSON.stringify(orderId ? { orderId } : {}),
  });
  return token;
}
