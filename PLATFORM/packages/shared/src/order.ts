/**
 * Sipariş durum makinesi (satıcı başına bir sipariş).
 *
 *  PENDING_PAYMENT ─► PAID_HELD ─► SHIPPED ─► DELIVERED ─► COMPLETED (hakediş aktarıldı)
 *        │                │           │           │
 *        ▼                ▼           ▼           ▼
 *    CANCELLED        CANCELLED    DISPUTED ◄─────┘
 *   (ödenmedi)       (satıcı iptal,   │
 *                     tam iade)       ▼
 *                                 COMPLETED (karar sonrası kısmi/tam iade + kalan aktarım)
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

const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING_PAYMENT: ["PAID_HELD", "CANCELLED"],
  PAID_HELD: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["DELIVERED", "DISPUTED"],
  DELIVERED: ["COMPLETED", "DISPUTED"],
  DISPUTED: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export class InvalidTransitionError extends Error {
  constructor(from: OrderStatus, to: OrderStatus) {
    super(`Geçersiz sipariş durumu geçişi: ${from} → ${to}`);
  }
}

export function assertTransition(from: OrderStatus, to: OrderStatus): void {
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING_PAYMENT: "Ödeme bekleniyor",
  PAID_HELD: "Ödendi, teslim onayı bekleniyor",
  SHIPPED: "Kargoda",
  DELIVERED: "Teslim edildi",
  DISPUTED: "İtiraz incelemede",
  COMPLETED: "Tamamlandı",
  CANCELLED: "İptal",
};

/**
 * Karar 13: Teslimattan sonra otomatik kabul penceresi.
 * Yeni satıcıların ilk siparişlerinde 5-7 gün, başarılı işlem arttıkça 48 saate iner.
 */
export interface HoldPolicyTier {
  minCompletedOrders: number;
  acceptanceHours: number;
}

export const DEFAULT_HOLD_POLICY: HoldPolicyTier[] = [
  { minCompletedOrders: 0, acceptanceHours: 7 * 24 },
  { minCompletedOrders: 3, acceptanceHours: 5 * 24 },
  { minCompletedOrders: 10, acceptanceHours: 72 },
  { minCompletedOrders: 25, acceptanceHours: 48 },
];

export function acceptanceWindowHours(
  sellerCompletedOrders: number,
  policy: HoldPolicyTier[] = DEFAULT_HOLD_POLICY,
): number {
  const tier = [...policy]
    .sort((a, b) => b.minCompletedOrders - a.minCompletedOrders)
    .find((t) => sellerCompletedOrders >= t.minCompletedOrders);
  return tier?.acceptanceHours ?? policy[0]!.acceptanceHours;
}

/**
 * Karar 17.3: B2B'de keyfi iade ("beğenmedim/satamadım") kapalıdır.
 */
export const DISPUTE_REASONS = ["MISSING", "WRONG_ITEM", "DEFECTIVE"] as const;
export type DisputeReason = (typeof DISPUTE_REASONS)[number];
export const DISPUTE_REASON_LABELS: Record<DisputeReason, string> = {
  MISSING: "Eksik ürün",
  WRONG_ITEM: "Yanlış ürün",
  DEFECTIVE: "Ayıplı / kusurlu ürün",
};
