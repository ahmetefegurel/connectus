/**
 * API yanıt tipleri. Kaynak: apps/api/src/modules/* routes.ts ve apps/api/src/db/schema.ts.
 * Tarihler JSON'da ISO string olarak gelir; tutarlar kuruş (integer).
 */
import type { CarrierMode, OrderStatus } from "./constants";

export type OrgType = "BUYER" | "SELLER" | "PLATFORM";
export type VerificationStatus = "PENDING" | "VERIFIED" | "REJECTED" | (string & {});
export type PackType = "SERI" | "KOLI";

export interface LoginResponse {
  token: string;
  orgType: OrgType;
}

export interface Me {
  user: { id: string; email: string; fullName: string; role: "OWNER" | "STAFF" | "ADMIN" };
  org: {
    id: string;
    type: OrgType;
    legalName: string;
    taxIdType: string;
    city: string;
    sellerKind: "MANUFACTURER" | "WHOLESALER" | null;
    manufacturerBadge: boolean;
    verificationStatus: VerificationStatus;
    hasIban: boolean;
    hasPspAccount: boolean;
    completedOrderCount: number;
  };
}

export interface Category {
  id: string;
  slug: string;
  name: string;
  parentId: string | null;
  defaultVatRate: number;
}

export interface ProductVariant {
  id: string;
  productId: string;
  color: string;
  sku: string | null;
  stockPacks: number;
}

export interface PriceTier {
  id?: string;
  productId?: string;
  minPacks: number;
  /** adet fiyatı, kuruş */
  unitPrice: number;
}

export interface SellerProduct {
  id: string;
  sellerOrgId: string;
  categoryId: string;
  title: string;
  description: string | null;
  packType: PackType;
  piecesPerPack: number;
  assortment: Record<string, number> | null;
  moqPacks: number;
  vatRate: number;
  vatIncluded: boolean;
  attributes: Record<string, string>;
  images: string[];
  status: "ACTIVE" | "PASSIVE" | (string & {});
  priceConfirmedAt: string;
  createdAt: string;
  updatedAt: string;
  variants: ProductVariant[];
  tiers: PriceTier[];
}

export interface CreateProductInput {
  categoryId: string;
  title: string;
  description?: string;
  packType: PackType;
  assortment?: Record<string, number>;
  piecesPerPack?: number;
  moqPacks: number;
  vatRate?: number;
  vatIncluded: boolean;
  images: string[];
  variants: { color: string; stockPacks: number }[];
  tiers: { minPacks: number; unitPrice: number }[];
}

export interface UpdateProductInput {
  variants?: { id: string; stockPacks: number }[];
  tiers?: { minPacks: number; unitPrice: number }[];
  status?: "ACTIVE" | "PASSIVE";
}

export interface OrgRef {
  id: string;
  legalName: string;
  city: string;
}

export interface OrderListItem {
  id: string;
  orderNo: string;
  status: OrderStatus;
  gross: number;
  createdAt: string;
  autoAcceptAt: string | null;
  counterpart?: OrgRef;
}

export interface OrderItem {
  id: string;
  productId: string;
  variantId: string;
  titleSnapshot: string;
  color: string;
  packType: PackType;
  piecesPerPack: number;
  assortment: Record<string, number> | null;
  packs: number;
  pieces: number;
  unitPrice: number;
  vatRate: number;
  net: number;
  vat: number;
  gross: number;
}

export interface Shipment {
  id: string;
  carrierCode: string;
  mode: CarrierMode;
  platformContracted: boolean;
  trackingNumber: string | null;
  proofPhotoUrl: string | null;
  shippedAt: string;
  deliveredAt: string | null;
  deliveryEvidence: string | null;
}

export interface Settlement {
  id: string;
  orderId: string;
  kind: "PARTIAL_RELEASE" | "FINAL_RELEASE" | (string & {});
  goodsGross: number;
  goodsNet: number;
  platformFee: number;
  platformFeeVat: number;
  paymentFee: number;
  stopaj: number;
  payout: number;
  pspReleaseRef: string | null;
  createdAt: string;
}

export interface ShippingAddress {
  fullName: string;
  phone: string;
  city: string;
  district: string;
  line: string;
}

export interface OrderDetail {
  id: string;
  orderNo: string;
  status: OrderStatus;
  method: "CARD" | "CARD_INSTALLMENT" | "BANK_TRANSFER";
  net: number;
  vat: number;
  gross: number;
  shippingAddress: ShippingAddress | null;
  invoiceEttn: string | null;
  invoiceUrl: string | null;
  paidAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  autoAcceptAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  items: OrderItem[];
  shipment: Shipment | null;
  dispute: { id: string; reason: string; status: string } | null;
  /** Yalnızca satıcıya gelir */
  settlements?: Settlement[];
  seller?: OrgRef;
  buyer?: OrgRef;
}

export interface Carrier {
  code: string;
  name: string;
  mode: CarrierMode;
  platformContracted: boolean;
}

export interface Conversation {
  id: string;
  buyerOrgId: string;
  sellerOrgId: string;
  productId: string | null;
  lastMessageAt: string | null;
  createdAt: string;
  counterpart?: { id: string; legalName: string };
}

export interface Message {
  id: string;
  senderOrgId: string;
  body: string;
  /** İletişim bilgisi maskelendiyse true */
  masked: boolean;
  createdAt: string;
  mine: boolean;
}

export interface SendMessageResponse {
  id: string;
  body: string;
  createdAt: string;
  warning?: string;
}
