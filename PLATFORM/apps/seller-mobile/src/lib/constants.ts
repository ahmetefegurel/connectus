/**
 * Bu dosyadaki sabitler packages/shared ile aynıdır (mirror).
 * Metro + npm workspace bağlantısı kapsam dışı olduğu için kopyalandı;
 * packages/shared değişirse burayı da güncelleyin.
 *  - ORDER_STATUS_LABELS → packages/shared/src/order.ts
 *  - CarrierMode         → packages/shared/src/carriers.ts
 *  - VAT oranları        → apps/api/src/modules/catalog/routes.ts (VAT_RATES)
 */

export const ORDER_STATUSES = [
  "PENDING_PAYMENT",
  "PAID_HELD",
  "SHIPPED",
  "DELIVERED",
  "DISPUTED",
  "COMPLETED",
  "CANCELLED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING_PAYMENT: "Ödeme bekleniyor",
  PAID_HELD: "Ödendi, güvencede",
  SHIPPED: "Kargoda",
  DELIVERED: "Teslim edildi",
  DISPUTED: "İtiraz incelemede",
  COMPLETED: "Tamamlandı",
  CANCELLED: "İptal",
};

export type CarrierMode = "PARCEL" | "AMBAR" | "OWN_VEHICLE";

/** KDV oranları baz puan (bps) cinsinden: 1000 = %10, 2000 = %20. Hazır giyimde varsayılan %10. */
export const VAT_OPTIONS = [
  { value: 1000, label: "%10" },
  { value: 2000, label: "%20" },
] as const;
export type VatRate = 100 | 1000 | 2000;

/** e-Fatura / e-Arşiv ETTN biçimi (API: lib/core.ts ETTN_RE) */
export const ETTN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Mirrors packages/shared/src/pricing.ts → orderedAssortment.
 * Postgres JSONB nesne anahtarlarının sırasını korumaz ({"S","M","L","XL"} → {"L","M","S","XL"}).
 * Beden dağılımını her zaman standart beden sırasıyla gösterin.
 */
const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "3XL", "4XL", "5XL", "STD", "STANDART"];

export function orderedAssortment(assortment: Record<string, number>): [string, number][] {
  const rank = (k: string) => {
    const n = Number(k);
    if (!Number.isNaN(n)) return 1000 + n; // 36, 38, 40...
    const i = SIZE_ORDER.indexOf(k.toUpperCase());
    return i === -1 ? 5000 : i;
  };
  return Object.entries(assortment).sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b, "tr"));
}
