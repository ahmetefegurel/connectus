import { applyBps, type Bps, type Kurus } from "./money";

/**
 * Karar 12: Platform komisyonu ile ödeme/taksit maliyeti tamamen ayrıdır.
 *  - Platform güvenli ödeme bedeli: satıcıdan, mal bedelinin KDV hariç tutarı üzerinden %2,2-%3,5 (+ %20 KDV, satıcıya faturalanır).
 *    KDV satıcının geliri değil, devlete geçer; komisyon onun üzerinden alınmaz (pazaryerlerinde yaygın uygulama)
 *  - Taksit vade farkı: alıcıya ödeme ekranında şeffaf gösterilir ve alıcı öder (PSP'ye geçer)
 *  - Tek çekim kart işlem bedeli: satıcı hakedişinden ayrı kalem olarak düşülür
 *  - Havale/EFT (PSP sanal IBAN): ~0
 *
 * ⚠️ Mali müşavir onayı gerekir: stopaj matrahı (NET/GROSS) ve oranı, komisyon matrahı.
 * Bu değerler kodda değil, konfigürasyonda tutulur.
 */

export type PaymentMethod = "CARD" | "CARD_INSTALLMENT" | "BANK_TRANSFER";

export interface FeeConfig {
  platformFeeRate: Bps; // ör. 300 = %3
  platformFeeVatRate: Bps; // komisyon faturası KDV'si, 2000 = %20
  /** Komisyon matrahı: NET = KDV hariç mal bedeli */
  platformFeeBase: "NET" | "GROSS";
  stopajRate: Bps; // 1.1.2025 e-ticaret stopajı, 100 = %1
  stopajBase: "NET" | "GROSS";
  cardFeeRate: Bps; // tek çekim PSP bedeli (satıcı)
  bankTransferFee: Kurus; // sabit
  /** Taksit sayısı -> alıcıya yansıyan vade farkı oranı (PSP tablosundan gelir) */
  installmentRates: Record<number, Bps>;
}

export const DEFAULT_FEE_CONFIG: FeeConfig = {
  platformFeeRate: 300,
  platformFeeVatRate: 2000,
  platformFeeBase: "NET",
  stopajRate: 100,
  stopajBase: "NET",
  cardFeeRate: 199,
  bankTransferFee: 0,
  installmentRates: { 2: 350, 3: 490, 6: 890, 9: 1290, 12: 1690 },
};

export class SettlementError extends Error {}

export interface BuyerChargeQuote {
  goodsGross: Kurus;
  installmentFee: Kurus;
  total: Kurus;
  installments: number;
}

export function quoteBuyerCharge(
  goodsGross: Kurus,
  method: PaymentMethod,
  installments: number,
  cfg: FeeConfig = DEFAULT_FEE_CONFIG,
): BuyerChargeQuote {
  if (method !== "CARD_INSTALLMENT") {
    return { goodsGross, installmentFee: 0, total: goodsGross, installments: 1 };
  }
  const rate = cfg.installmentRates[installments];
  if (rate === undefined) throw new SettlementError(`${installments} taksit desteklenmiyor`);
  const installmentFee = applyBps(goodsGross, rate);
  return { goodsGross, installmentFee, total: goodsGross + installmentFee, installments };
}

export interface SettlementBreakdown {
  goodsGross: Kurus;
  platformFee: Kurus;
  platformFeeVat: Kurus;
  paymentFee: Kurus;
  stopaj: Kurus;
  payout: Kurus;
}

/**
 * Satıcıya serbest bırakılacak tutarın hakediş dökümü.
 * Kısmi itirazda (Karar 17.2) yalnızca serbest bırakılan kısım için çağrılır.
 */
export function computeSettlement(
  part: { gross: Kurus; net: Kurus },
  method: PaymentMethod,
  cfg: FeeConfig = DEFAULT_FEE_CONFIG,
  platformFeeRateOverride?: Bps,
): SettlementBreakdown {
  const feeRate = platformFeeRateOverride ?? cfg.platformFeeRate;
  const platformFee = applyBps(cfg.platformFeeBase === "NET" ? part.net : part.gross, feeRate);
  const platformFeeVat = applyBps(platformFee, cfg.platformFeeVatRate);
  const paymentFee =
    method === "BANK_TRANSFER" ? (part.gross > 0 ? cfg.bankTransferFee : 0) : applyBps(part.gross, cfg.cardFeeRate);
  const stopaj = applyBps(cfg.stopajBase === "NET" ? part.net : part.gross, cfg.stopajRate);
  const payout = part.gross - platformFee - platformFeeVat - paymentFee - stopaj;
  if (payout < 0) throw new SettlementError("Hakediş negatif olamaz");
  return { goodsGross: part.gross, platformFee, platformFeeVat, paymentFee, stopaj, payout };
}
