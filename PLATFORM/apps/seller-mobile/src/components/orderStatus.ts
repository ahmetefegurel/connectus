import { ORDER_STATUS_LABELS, type OrderStatus } from "@/src/lib/constants";

export function statusLabel(s: OrderStatus): string {
  return ORDER_STATUS_LABELS[s] ?? s;
}

export function statusTone(s: OrderStatus): "neutral" | "good" | "warn" | "bad" {
  switch (s) {
    case "PAID_HELD":
      return "warn"; // satıcıdan aksiyon bekleniyor
    case "COMPLETED":
    case "DELIVERED":
      return "good";
    case "DISPUTED":
    case "CANCELLED":
      return "bad";
    default:
      return "neutral";
  }
}
