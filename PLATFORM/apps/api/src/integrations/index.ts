import { randomUUID } from "node:crypto";
import type { PaymentMethod } from "@tedarikhub/shared";
import { verifySignature } from "./signing";

/** Geliştirme ve testlerdeki sahte adaptörlerin webhook anahtarı; prod'da kullanılamaz (bkz. integrations/profile.ts) */
export const DEV_WEBHOOK_SECRET = "dev-webhook-secret";

/**
 * Dış servis adaptörleri. MVP'de mock implementasyonlar ile çalışır.
 * Gerçek entegrasyonlar (iyzico / PayTR / Param / Moka United / Craftgate, kargo API'leri,
 * GİB mükellef sorgusu, e-Fatura entegratörü) aynı arayüzü uygular, başka kod değişmez.
 */

// ───────────── Ödeme kuruluşu (PSP) — Karar 10 ─────────────
export interface PspAdapter {
  name: string;
  /** Arayüzde gösterilen ad, ör. "Paycell (simülasyon)" */
  label?: string;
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
  label = "Ödeme kuruluşu (simülasyon)";
  calls: { op: string; input: unknown }[] = [];
  constructor(protected webhookSecret = DEV_WEBHOOK_SECRET) {}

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
  verifyWebhook(signature: string | undefined, rawBody: string) {
    return verifySignature(this.webhookSecret, signature, rawBody);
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

// ───────────── Operatör ağ sinyalleri (GSMA Open Gateway / CAMARA) ─────────────
/** CAMARA eşleşme sonucu: eşleşti, eşleşmedi, operatör bu alanı karşılaştıramıyor */
export type MatchResult = "true" | "false" | "not_available";

export interface OperatorSignals {
  /** "mock" ya da gerçek ağ geçidinin adı */
  name: string;
  /**
   * CAMARA SIM Swap (retrieve-date): hattın son SIM değişikliği. İzlenen dönemde değişiklik yoksa null.
   * supported=false: numara bu ağ geçidinin kapsadığı bir operatörde değil (sinyal yok, karar verilmez).
   */
  simSwapDate(phoneE164: string): Promise<{ supported: boolean; latestSimChange: Date | null }>;
  /** CAMARA KYC Match: verilen ad soyad hat sahibinin operatör kaydıyla eşleşiyor mu (operatör adı söylemez, yalnızca eşleşmeyi) */
  kycMatch(
    phoneE164: string,
    input: { givenName: string; familyName: string },
  ): Promise<{ supported: boolean; nameMatch: MatchResult; nameMatchScore?: number }>;
  /**
   * CAMARA KYC Tenure: hat verilen tarihten beri aynı abonede mi (evet/hayır) ve hat türü. Tarih vermeden süre öğrenilmez;
   * çağıran taraf 3 ve 1 yıl gibi eşiklerle sorar.
   */
  tenure?(phoneE164: string, since: Date): Promise<{ supported: boolean; tenureDateCheck: boolean; contractType?: ContractType }>;
  /** CAMARA Call Forwarding Signal: hatta koşulsuz arama yönlendirme açık mı (doğrulama aramasını dolandırıcıya çevirmenin yolu) */
  callForwarding?(phoneE164: string): Promise<{ supported: boolean; active: boolean }>;
  /**
   * CAMARA Number Verification: işlemi yapan cihazın mobil bağlantısı bu numaraya mı ait. Gerçekte kullanıcının telefonundaki
   * mobil veri oturumuyla (ağ tabanlı yetkilendirme) yapılır, SMS kodu gerekmez.
   */
  numberVerify?(phoneE164: string): Promise<{ supported: boolean; verified: boolean }>;
}

/** CAMARA KYC Tenure hat türü: faturalı (PAYM), ön ödemeli (PAYG), kurumsal (Business) */
export type ContractType = "PAYM" | "PAYG" | "Business";

export interface MockLine {
  /** Son SIM değişikliği (yoksa izlenen dönemde değişiklik yok) */
  simChangedAt?: Date;
  /** Hat sahibinin operatör kaydındaki adı; verilmezse sorulan adla eşleşir */
  holder?: { givenName: string; familyName: string };
  /** false: numara ağ geçidinin kapsamadığı bir operatörde */
  supported?: boolean;
  /** Hattın bu aboneye bağlandığı tarih (verilmezse yeni hat sayılır: süre eşiklerini geçmez) */
  since?: Date;
  contractType?: ContractType;
  /** Koşulsuz arama yönlendirme açık */
  forwarding?: boolean;
  /** Numara doğrulaması bu cihazda başarısız (ör. başka cihazdan deneniyor); verilmezse başarılı */
  deviceMismatch?: boolean;
}

const norm = (s: string) => s.toLocaleLowerCase("tr-TR").replace(/\s+/g, " ").trim();

/**
 * Geliştirme ve demo için operatör sinyalleri. Numaraya göre tanımlı hatlar, tanımsız numara "temiz hat" gibi davranır.
 * simulateSimSwap demo panelinden "SIM değişti" senaryosunu canlı göstermek için.
 */
export class MockOperatorSignals implements OperatorSignals {
  name = "mock";
  calls: { op: string; phone: string }[] = [];
  private lines: Map<string, MockLine>;
  constructor(lines: Record<string, MockLine> = {}) {
    this.lines = new Map(Object.entries(lines));
  }
  async simSwapDate(phone: string) {
    this.calls.push({ op: "simSwapDate", phone });
    const l = this.lines.get(phone);
    if (l?.supported === false) return { supported: false, latestSimChange: null };
    return { supported: true, latestSimChange: l?.simChangedAt ?? null };
  }
  async kycMatch(phone: string, input: { givenName: string; familyName: string }) {
    this.calls.push({ op: "kycMatch", phone });
    const l = this.lines.get(phone);
    if (l?.supported === false) return { supported: false, nameMatch: "not_available" as const };
    if (!l?.holder) return { supported: true, nameMatch: "true" as const };
    const given = norm(l.holder.givenName) === norm(input.givenName);
    const family = norm(l.holder.familyName) === norm(input.familyName);
    if (given && family) return { supported: true, nameMatch: "true" as const };
    // CAMARA, eşleşmeyen adda 0-100 benzerlik puanı döner; burada ad ve soyadın tutup tutmamasına göre kaba bir puan
    return { supported: true, nameMatch: "false" as const, nameMatchScore: family ? 55 : given ? 40 : 10 };
  }
  async tenure(phone: string, since: Date) {
    this.calls.push({ op: "tenure", phone });
    const l = this.lines.get(phone);
    if (l?.supported === false) return { supported: false, tenureDateCheck: false };
    return { supported: true, tenureDateCheck: !!l?.since && l.since.getTime() <= since.getTime(), ...(l?.contractType ? { contractType: l.contractType } : {}) };
  }
  async callForwarding(phone: string) {
    this.calls.push({ op: "callForwarding", phone });
    const l = this.lines.get(phone);
    if (l?.supported === false) return { supported: false, active: false };
    return { supported: true, active: !!l?.forwarding };
  }
  async numberVerify(phone: string) {
    this.calls.push({ op: "numberVerify", phone });
    const l = this.lines.get(phone);
    if (l?.supported === false) return { supported: false, verified: false };
    return { supported: true, verified: !l?.deviceMismatch };
  }
  /** Test/demo: numara doğrulaması bu cihazda başarısız olsun (başka cihazdan deneme) */
  simulateDeviceMismatch(phone: string, mismatch: boolean) {
    const l = this.lines.get(phone) ?? {};
    this.lines.set(phone, { ...l, deviceMismatch: mismatch });
  }
  /** Demo: hatta arama yönlendirmeyi aç/kapat */
  simulateForwarding(phone: string, active: boolean) {
    const l = this.lines.get(phone) ?? {};
    this.lines.set(phone, { ...l, forwarding: active });
  }
  /** Demo: hatta şimdi SIM değişikliği olmuş gibi yap (at verilmezse kaldır) */
  simulateSimSwap(phone: string, at: Date | null) {
    const l = this.lines.get(phone) ?? {};
    this.lines.set(phone, { ...l, simChangedAt: at ?? undefined });
  }
}

// ───────────── Vadeli alım finansman ortağı (banka / faktoring) ─────────────
/**
 * Vadeye alınan tutarı siparişte ödeme kuruluşundaki emanet hesabına yatırır, vade sonunda alıcıdan tahsil eder.
 * Alıcının geri ödemesi ortağa gider; platform parayı hiç tutmaz.
 */
export interface FinancingPartner {
  name: string;
  /** Arayüzde gösterilen ad, ör. "Financell (simülasyon)" */
  label?: string;
  /** Vadeye alınan tutarı emanete aktar; dönen referans ortağın kredi kaydıdır */
  fund(input: { planId: string; checkoutId: string; buyerOrgId: string; amount: number; dueDate: Date }): Promise<{ ref: string }>;
  /** Alıcıya geri ödeme için size özel IBAN üret (kart ile ödeme sayfası da olabilir) */
  initRepayment(input: { planId: string; ref: string; amount: number }): Promise<{ repaymentRef: string; virtualIban: string }>;
  /** İade/iptalde vadeli anaparadan düşülen tutarı ortağa bildir */
  reducePrincipal(input: { ref: string; amount: number }): Promise<{ ok: true }>;
  verifyWebhook(signature: string | undefined, rawBody: string): boolean;
}

export class MockFinancingPartner implements FinancingPartner {
  name = "mock";
  label = "Finansman ortağı (simülasyon)";
  calls: { op: string; input: unknown }[] = [];
  constructor(protected webhookSecret = DEV_WEBHOOK_SECRET) {}
  async fund(input: Parameters<FinancingPartner["fund"]>[0]) {
    this.calls.push({ op: "fund", input });
    return { ref: `fin_${randomUUID().slice(0, 8)}` };
  }
  async initRepayment(input: Parameters<FinancingPartner["initRepayment"]>[0]) {
    this.calls.push({ op: "initRepayment", input });
    return { repaymentRef: `rep_${randomUUID().slice(0, 8)}`, virtualIban: "TR41 0001 2009 8760 0010 0045 12" };
  }
  async reducePrincipal(input: Parameters<FinancingPartner["reducePrincipal"]>[0]) {
    this.calls.push({ op: "reducePrincipal", input });
    return { ok: true as const };
  }
  verifyWebhook(signature: string | undefined, rawBody: string) {
    return verifySignature(this.webhookSecret, signature, rawBody);
  }
}

// ───────────── Bildirim kanalı (BiP, SMS…) ─────────────
/** Kullanıcının telefonuna kısa bildirim. Gönderilemezse akış durmaz; sonuç denetim kaydına yazılır. */
export interface Notifier {
  name: string;
  label?: string;
  send(msg: { toPhone: string; kind: string; text: string; ref?: string }): Promise<{ id: string; delivered: boolean }>;
}

/** Testler ve geliştirme: gönderileni yalnızca kaydeder */
export class MockNotifier implements Notifier {
  name = "mock";
  label = "Bildirim (kayıt)";
  sent: { toPhone: string; kind: string; text: string; ref?: string; id: string }[] = [];
  async send(msg: Parameters<Notifier["send"]>[0]) {
    const id = `ntf_${randomUUID().slice(0, 8)}`;
    this.sent.push({ ...msg, id });
    return { id, delivered: true };
  }
}

export interface Integrations {
  psp: PspAdapter;
  carrier: CarrierAdapter;
  taxpayer: TaxpayerVerifier;
  operator: OperatorSignals;
  financing: FinancingPartner;
  notifier: Notifier;
}

export function mockIntegrations(
  operatorLines: Record<string, MockLine> = {},
): Integrations & { psp: MockPsp; carrier: MockCarrier; operator: MockOperatorSignals; financing: MockFinancingPartner; notifier: MockNotifier } {
  return {
    psp: new MockPsp(),
    carrier: new MockCarrier(),
    taxpayer: new MockTaxpayerVerifier(),
    operator: new MockOperatorSignals(operatorLines),
    financing: new MockFinancingPartner(),
    notifier: new MockNotifier(),
  };
}
