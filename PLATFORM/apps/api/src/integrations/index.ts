import { randomUUID } from "node:crypto";
import type { PaymentMethod } from "@tedarikhub/shared";

/**
 * Dış servis adaptörleri. MVP'de mock implementasyonlar ile çalışır.
 * Gerçek entegrasyonlar (iyzico / PayTR / Param / Moka United / Craftgate, kargo API'leri,
 * GİB mükellef sorgusu, e-Fatura entegratörü) aynı arayüzü uygular, başka kod değişmez.
 */

// ───────────── Ödeme kuruluşu (PSP) — Karar 10 ─────────────
export interface PspAdapter {
  name: string;
  /** Alt üye işyeri kaydı: satıcı onaylandığında */
  createSubMerchant(input: { orgId: string; legalName: string; taxId: string; iban: string }): Promise<{
    subMerchantKey: string;
  }>;
  /**
   * Ödeme başlatma. Kart bilgisi platforma hiç gelmez: kart/taksitte PSP'nin 3D Secure ödeme
   * sayfasına yönlendirilir, havalede alt üye işyeri havuz sanal IBAN'ı döner.
   */
  initPayment(input: {
    checkoutId: string;
    method: PaymentMethod;
    installments: number;
    total: number;
    splits: { orderId: string; subMerchantKey: string; amount: number }[];
  }): Promise<{ pspPaymentId: string; paymentPageUrl?: string; virtualIban?: string }>;
  /** Bloke tutarın satıcıya serbest bırakılması (onay) */
  release(input: { pspPaymentId: string; orderId: string; subMerchantKey: string; payout: number }): Promise<{
    ref: string;
  }>;
  /** Tam/kısmi iade */
  refund(input: { pspPaymentId: string; orderId: string; amount: number }): Promise<{ ref: string }>;
  verifyWebhook(signature: string | undefined, rawBody: string): boolean;
}

export class MockPsp implements PspAdapter {
  name = "mock";
  calls: { op: string; input: unknown }[] = [];
  constructor(private webhookSecret = "mock-secret") {}

  async createSubMerchant(input: { orgId: string }) {
    this.calls.push({ op: "createSubMerchant", input });
    return { subMerchantKey: `sm_${input.orgId.slice(0, 8)}` };
  }
  async initPayment(input: Parameters<PspAdapter["initPayment"]>[0]) {
    this.calls.push({ op: "initPayment", input });
    const pspPaymentId = `pay_${randomUUID()}`;
    if (input.method === "BANK_TRANSFER") {
      // Satıcı alt üye işyeri havuzuna bağlı, siparişe özel sanal IBAN (örnek)
      return { pspPaymentId, virtualIban: "TR98 0006 4000 0011 2345 6789 01" };
    }
    return { pspPaymentId, paymentPageUrl: `/odeme/mock-3ds/${input.checkoutId}` };
  }
  async release(input: Parameters<PspAdapter["release"]>[0]) {
    this.calls.push({ op: "release", input });
    return { ref: `rel_${randomUUID().slice(0, 8)}` };
  }
  async refund(input: Parameters<PspAdapter["refund"]>[0]) {
    this.calls.push({ op: "refund", input });
    return { ref: `ref_${randomUUID().slice(0, 8)}` };
  }
  verifyWebhook(signature: string | undefined) {
    return signature === this.webhookSecret;
  }
}

// ───────────── Kargo takip — Karar 9 / 17.1 ─────────────
export interface CarrierTrackingResult {
  status: "IN_TRANSIT" | "DELIVERED" | "UNKNOWN";
  deliveredAt?: Date;
  weightKg?: string;
  desi?: string;
}

export interface CarrierAdapter {
  track(carrierCode: string, trackingNumber: string): Promise<CarrierTrackingResult>;
}

/** Geliştirme ortamında teslimatı elle simüle etmek için. */
export class MockCarrier implements CarrierAdapter {
  private statuses = new Map<string, CarrierTrackingResult>();
  setStatus(carrierCode: string, trackingNumber: string, r: CarrierTrackingResult) {
    this.statuses.set(`${carrierCode}:${trackingNumber}`, r);
  }
  async track(carrierCode: string, trackingNumber: string) {
    return this.statuses.get(`${carrierCode}:${trackingNumber}`) ?? { status: "IN_TRANSIT" as const };
  }
}

// ───────────── GİB mükellef doğrulama — Karar 5 / 7 ─────────────
export interface TaxpayerVerifier {
  verify(taxId: string): Promise<{ active: boolean; eInvoiceRegistered: boolean }>;
}

export class MockTaxpayerVerifier implements TaxpayerVerifier {
  constructor(private inactive = new Set<string>()) {}
  async verify(taxId: string) {
    return { active: !this.inactive.has(taxId), eInvoiceRegistered: true };
  }
}

export interface Integrations {
  psp: PspAdapter;
  carrier: CarrierAdapter;
  taxpayer: TaxpayerVerifier;
}

export function mockIntegrations(): Integrations & { psp: MockPsp; carrier: MockCarrier } {
  return { psp: new MockPsp(), carrier: new MockCarrier(), taxpayer: new MockTaxpayerVerifier() };
}
