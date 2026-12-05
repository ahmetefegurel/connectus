import type { OrderStatus } from "@tedarikhub/shared";

export interface BriefOrder {
  orderId: string;
  orderNo: string;
  gross: number;
  createdAt: string;
  status: OrderStatus;
}

export interface SellerStats {
  last30Days: {
    orders: number;
    gross: number;
    avgOrderValue: number;
    completed: number;
    daily: { date: string; orders: number; gross: number }[];
  };
  previous30Days: { orders: number; gross: number };
  topProducts: { productId: string; title: string; packs: number; gross: number; orders: number }[];
  products: { total: number; active: number; draft: number; passive: number; stalePrices: number; withoutTiers: number };
  lowStock: { productId: string; title: string; variantId: string; color: string; stockPacks: number }[];
  actions: {
    invoiceNeeded: number;
    shipNeeded: number;
    disputes: number;
    orders: { invoiceNeeded: BriefOrder[]; shipNeeded: BriefOrder[]; disputes: BriefOrder[] };
  };
}

export interface SellerSummary {
  pendingInEscrow: number;
  pendingOrderCount: number;
  releasedToDate: number;
  releasedGrossToDate: number;
  refundedToDate: number;
  thisMonthGross: number;
  thisMonthOrders: number;
  feesBreakdown: { platformFee: number; platformFeeVat: number; paymentFee: number; stopaj: number };
  feeRates: {
    platformFeeRate: number;
    platformFeeVatRate: number;
    cardFeeRate: number;
    stopajRate: number;
    stopajBase: "NET" | "GROSS";
    promotional: boolean;
  };
  nextReleaseEstimates: { orderId: string; orderNo: string; amount: number; estimatedPayout: number; eta: string }[];
  holdPolicy: {
    completedOrders: number;
    holdHours: number;
    tiers: { minCompletedOrders: number; acceptanceHours: number }[];
    nextTier: { minCompletedOrders: number; acceptanceHours: number; ordersRemaining: number } | null;
  };
  iban: string | null;
  payoutAccountVerified: boolean;
  verificationStatus: string;
}

export interface SellerTx {
  id: string;
  type: "SETTLEMENT" | "REFUND";
  kind: string;
  orderId: string;
  orderNo: string;
  method: string;
  createdAt: string;
  goodsGross: number;
  goodsNet: number | null;
  platformFee: number;
  platformFeeVat: number;
  paymentFee: number;
  stopaj: number;
  payout: number;
  amount: number;
  reason: string | null;
  ref: string | null;
}

export interface SellerProfile {
  id: string;
  legalName: string;
  manufacturerBadge: boolean;
  sellerKind: string | null;
  stats: {
    reviewCount: number;
    ratingAvg: number | null;
    ratingQuality: number | null;
    ratingService: number | null;
    ratingDelivery: number | null;
    completedOrderCount: number;
    productCount: number;
    memberSince: string;
    responseRate: number | null;
    onTimeRate: number | null;
    avgResponseMinutes: number | null;
  };
}
