export const RFQ_UNITS = ["adet", "kg", "litre", "metre", "paket"] as const;

export type RfqStatus = "OPEN" | "AWARDED" | "CLOSED";
export type QuoteStatus = "SENT" | "ACCEPTED" | "REJECTED";

export const RFQ_STATUS: Record<RfqStatus, { label: string; tone: string }> = {
  OPEN: { label: "Açık", tone: "badge-info" },
  AWARDED: { label: "Kazanan seçildi", tone: "badge-ok" },
  CLOSED: { label: "Kapandı", tone: "" },
};

export const QUOTE_STATUS: Record<QuoteStatus, { label: string; tone: string }> = {
  SENT: { label: "Değerlendiriliyor", tone: "badge-info" },
  ACCEPTED: { label: "Kabul edildi", tone: "badge-ok" },
  REJECTED: { label: "Reddedildi", tone: "" },
};

export interface Category {
  id: string;
  slug: string;
  name: string;
  sector: string;
}

export interface RfqBase {
  id: string;
  title: string;
  description: string | null;
  categoryId: string | null;
  category: Category | null;
  quantity: number;
  unit: string;
  targetUnitPrice: number | null;
  deliveryCity: string | null;
  neededBy: string | null;
  status: RfqStatus;
  createdAt: string;
}

export interface MyRfq extends RfqBase {
  quoteCount: number;
  bestUnitPrice: number | null;
}

export interface Quote {
  id: string;
  rfqId: string;
  sellerOrgId: string;
  productId: string | null;
  unitPrice: number;
  leadTimeDays: number;
  note: string | null;
  status: QuoteStatus;
  createdAt: string;
  seller: {
    id: string;
    legalName: string;
    city: string;
    manufacturerBadge: boolean;
    sellerKind: string | null;
    completedOrderCount: number;
    responseRateBps: number | null;
  };
  product: { id: string; title: string } | null;
}

export interface BuyerRfqDetail extends RfqBase {
  quotes: Quote[];
  quoteCount: number;
}
