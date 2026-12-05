import { describe, expect, it } from "vitest";
import {
  acceptanceWindowHours,
  assertTransition,
  computeSettlement,
  isValidTckn,
  isValidVkn,
  maskContactInfo,
  priceLine,
  quoteBuyerCharge,
  validateTiers,
  type PricingInput,
} from "./index";

describe("vergi kimlik doğrulama", () => {
  it("geçerli VKN'yi kabul eder, hatalı kontrol hanesini reddeder", () => {
    expect(isValidVkn("1234567891")).toBe(false);
    expect(isValidVkn("4765432103")).toBe(true);
    expect(isValidVkn("4765432104")).toBe(false);
  });
  it("TCKN algoritması", () => {
    expect(isValidTckn("10000000146")).toBe(true);
    expect(isValidTckn("10000000147")).toBe(false);
    expect(isValidTckn("01234567890")).toBe(false);
  });
});

describe("seri/koli fiyatlama", () => {
  const seri: PricingInput = {
    piecesPerPack: 6, // S1 M2 L2 XL1
    moqPacks: 2,
    tiers: [
      { minPacks: 2, unitPrice: 25_000 }, // 250 TL/adet
      { minPacks: 10, unitPrice: 22_500 },
    ],
    vatRate: 1000,
    vatIncluded: false,
  };

  it("MOQ altını reddeder", () => {
    expect(() => priceLine(seri, 1)).toThrow(/Minimum/);
  });
  it("kademe ve KDV hariç fiyat", () => {
    const l = priceLine(seri, 10);
    expect(l.pieces).toBe(60);
    expect(l.unitPrice).toBe(22_500);
    expect(l.net).toBe(1_350_000);
    expect(l.vat).toBe(135_000);
    expect(l.gross).toBe(1_485_000);
  });
  it("KDV dahil fiyatta net + kdv = brüt", () => {
    const l = priceLine({ ...seri, vatIncluded: true }, 2);
    expect(l.gross).toBe(300_000);
    expect(l.net + l.vat).toBe(300_000);
    expect(l.net).toBe(272_727);
  });
  it("kademe doğrulaması", () => {
    expect(() => validateTiers([{ minPacks: 3, unitPrice: 100 }], 2)).toThrow();
    expect(() =>
      validateTiers(
        [
          { minPacks: 2, unitPrice: 100 },
          { minPacks: 5, unitPrice: 120 },
        ],
        2,
      ),
    ).toThrow();
  });
});

describe("ödeme ve hakediş", () => {
  it("taksit vade farkı alıcıya yansır", () => {
    const q = quoteBuyerCharge(100_000, "CARD_INSTALLMENT", 3);
    expect(q.installmentFee).toBe(4_900);
    expect(q.total).toBe(104_900);
    expect(quoteBuyerCharge(100_000, "BANK_TRANSFER", 6).total).toBe(100_000);
  });
  it("hakediş: komisyon (KDV hariç tutardan) + kdv + işlem bedeli + stopaj", () => {
    const s = computeSettlement({ gross: 110_000, net: 100_000 }, "CARD");
    // Varsayılan oran Başlangıç paketininki: %3,5
    expect(s.platformFee).toBe(3_500);
    expect(s.platformFeeVat).toBe(700);
    expect(s.paymentFee).toBe(2_189);
    expect(s.stopaj).toBe(1_000);
    expect(s.payout).toBe(110_000 - 3_500 - 700 - 2_189 - 1_000);
  });
  it("havalede işlem bedeli yok", () => {
    expect(computeSettlement({ gross: 110_000, net: 100_000 }, "BANK_TRANSFER").paymentFee).toBe(0);
  });
});

describe("sipariş kuralları", () => {
  it("geçersiz geçişi reddeder", () => {
    expect(() => assertTransition("PENDING_PAYMENT", "SHIPPED")).toThrow();
    expect(() => assertTransition("SHIPPED", "DELIVERED")).not.toThrow();
  });
  it("yeni satıcıda 7 gün, tecrübelide 48 saat", () => {
    expect(acceptanceWindowHours(0)).toBe(168);
    expect(acceptanceWindowHours(12)).toBe(72);
    expect(acceptanceWindowHours(40)).toBe(48);
  });
});

describe("iletişim bilgisi maskeleme", () => {
  it("telefon, IBAN, e-posta ve WhatsApp ifadesini yakalar", () => {
    const r = maskContactInfo(
      "Abi wpden yaz 0532 123 45 67, iban TR33 0006 1005 1978 6457 8413 26, mail a.b@firma.com",
    );
    expect(r.masked).not.toContain("0532");
    expect(r.masked).not.toContain("TR33");
    expect(r.masked).not.toContain("@firma");
    expect(r.findings).toEqual(expect.arrayContaining(["PHONE", "IBAN", "EMAIL", "OFF_PLATFORM_KEYWORD"]));
  });
  it("normal sipariş mesajına dokunmaz", () => {
    const r = maskContactInfo("Siyah renkten 12 seri alırım, 3 gün içinde kargolar mısınız?");
    expect(r.findings).toEqual([]);
    expect(r.masked).toBe("Siyah renkten 12 seri alırım, 3 gün içinde kargolar mısınız?");
  });
});

describe("beden sıralaması", () => {
  it("harf ve numara bedenlerini standart sıraya koyar", async () => {
    const { orderedAssortment } = await import("./index");
    expect(orderedAssortment({ L: 2, M: 2, S: 1, XL: 1 }).map(([k]) => k)).toEqual(["S", "M", "L", "XL"]);
    expect(orderedAssortment({ "42": 1, "36": 1, "40": 2 }).map(([k]) => k)).toEqual(["36", "40", "42"]);
  });
});

import { companyBreakEven, corporateTax, incomeTax, marginalRateBps } from "./tax";
describe("vergi tahmini", () => {
  it("artan oranlı gelir vergisi dilimleri", () => {
    expect(incomeTax(100_000_00)).toBe(15_000_00);
    expect(incomeTax(200_000_00)).toBe(23_700_00 + 8_400_00);
    expect(marginalRateBps(500_000_00)).toBe(2700);
    expect(incomeTax(-5)).toBe(0);
  });
  it("şirketleşme eşiği: üstünde kurumlar vergisi daha düşük", () => {
    const be = companyBreakEven();
    expect(incomeTax(be + 50_000_00)).toBeGreaterThan(corporateTax(be + 50_000_00));
    expect(incomeTax(be - 50_000_00)).toBeLessThanOrEqual(corporateTax(be - 50_000_00));
  });
});
