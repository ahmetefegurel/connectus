import type { OrderStatus } from "@tedarikhub/shared";

export interface OrderRow {
  id: string;
  orderNo: string;
  status: OrderStatus;
  gross: number;
  createdAt: string;
  autoAcceptAt: string | null;
  counterpart?: { legalName: string; city: string };
}

export interface BuyerSummary {
  totalSpent: number;
  totalPaid: number;
  installmentFeesPaid: number;
  inEscrow: number;
  refunded: number;
  installmentUsage: number;
  paymentCount: number;
  activeOrders: number;
  ordersByStatus: Record<OrderStatus, number>;
  awaitingAcceptance: { orderId: string; orderNo: string; gross: number; autoAcceptAt: string | null }[];
}

export interface BuyerTx {
  id: string;
  type: "PAYMENT" | "REFUND";
  status: string;
  createdAt: string;
  method: string | null;
  installments: number;
  goodsGross: number;
  installmentFee: number;
  amount: number;
  orderNos: string[];
  orderId: string | null;
  reason: string | null;
}

export interface Address {
  id: string;
  label: string;
  fullName: string;
  phone: string;
  city: string;
  district: string;
  line: string;
  isDefault: boolean;
}
