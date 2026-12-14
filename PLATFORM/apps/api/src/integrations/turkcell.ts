/**
 * Turkcell ekosistemi adaptörleri: Paycell (ödeme ve emanet), Financell (vadeli alımın finansmanı), BiP (bildirim).
 *
 * Üçü de SİMÜLASYON: davranışları sahte adaptörlerle aynıdır, yalnızca kimlikleri, referans biçimleri ve arayüzdeki adları
 * bu kurumlara göre kurulmuştur. Gerçek bağlantı için her kurumla sözleşme ve kurumun kendi API belgeleri gerekir
 * (Paycell: pazaryeri/alt üye işyeri ve bloke ödeme modeli; Financell: ticari finansman ve geri ödeme bildirimi;
 * BiP: kurumsal mesaj kanalı). O gün yalnızca bu dosyadaki sınıflar değişir, `PspAdapter`, `FinancingPartner` ve
 * `Notifier` arayüzlerini kullanan kodun geri kalanı değişmez.
 *
 * Marka notu: arayüzde yalnızca entegrasyon adı yazılır, logo kullanılmaz (yarışma taahhütnamesi Turkcell'in isim ve
 * logolarının izinsiz kullanılmasını yasaklıyor).
 */
import { randomUUID } from "node:crypto";
import { MockFinancingPartner, MockPsp, type FinancingPartner, type Notifier, type PspAdapter } from "./index";

/** Paycell: alıcının ödemesi teslim onayına kadar Paycell'de bloke kalır, onaydan sonra satıcının alt üye işyerine aktarılır */
export class PaycellPsp extends MockPsp {
  name = "paycell";
  label = "Paycell (simülasyon)";

  async createSubMerchant(input: Parameters<PspAdapter["createSubMerchant"]>[0]) {
    await super.createSubMerchant(input);
    return { subMerchantKey: `PCL-SM-${input.orgId.replace(/-/g, "").slice(0, 10).toUpperCase()}` };
  }
  async initPayment(input: Parameters<PspAdapter["initPayment"]>[0]) {
    const r = await super.initPayment(input);
    return { ...r, pspPaymentId: `PCL-${randomUUID()}` };
  }
  async release(input: Parameters<PspAdapter["release"]>[0]) {
    await super.release(input);
    return { ref: `PCL-REL-${randomUUID().slice(0, 8).toUpperCase()}` };
  }
  async refund(input: Parameters<PspAdapter["refund"]>[0]) {
    await super.refund(input);
    return { ref: `PCL-RFD-${randomUUID().slice(0, 8).toUpperCase()}` };
  }
}

/** Financell: vadeye alınan tutarı satıcıya Paycell emaneti üzerinden öder, vade sonunda alıcıdan tahsil eder */
export class FinancellPartner extends MockFinancingPartner {
  name = "financell";
  label = "Financell (simülasyon)";

  async fund(input: Parameters<FinancingPartner["fund"]>[0]) {
    await super.fund(input);
    return { ref: `FNC-${randomUUID().slice(0, 8).toUpperCase()}` };
  }
  async initRepayment(input: Parameters<FinancingPartner["initRepayment"]>[0]) {
    const r = await super.initRepayment(input);
    return { ...r, repaymentRef: `FNC-RP-${randomUUID().slice(0, 8).toUpperCase()}` };
  }
}

/**
 * BiP: vade hatırlatmaları ve sipariş durumları kullanıcının telefonuna BiP mesajı olarak gider.
 * Simülasyonda mesajlar bellekte tutulur; kalıcı kayıt denetim günlüğündedir (modules/notify).
 */
export class SimulatedBip implements Notifier {
  name = "bip";
  label = "BiP (simülasyon)";
  outbox: { id: string; toPhone: string; kind: string; text: string; ref?: string; at: Date }[] = [];

  async send(msg: Parameters<Notifier["send"]>[0]) {
    const id = `BIP-${randomUUID().slice(0, 8).toUpperCase()}`;
    this.outbox.push({ ...msg, id, at: new Date() });
    if (this.outbox.length > 500) this.outbox.splice(0, this.outbox.length - 500);
    return { id, delivered: true };
  }
}
