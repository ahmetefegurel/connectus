import { describe, expect, it } from "vitest";
import { checkFilters, monthlyDemand } from "./filters";
import { capacityFit, scoreMatch } from "./score";
import { profileCompleteness, trustScore } from "./trust";
import type { Manufacturer, MatchRequest } from "./types";

// Demo talebi: "Ayda 5.000 adet %100 pamuk baskılı basic tişört, OEKO-TEX, teslim İstanbul, 6 hafta."
const req: MatchRequest = {
  hs6: ["610910"],
  quantity: 5000,
  period: "aylik",
  certifications: ["OEKO_TEX"],
  deliveryCity: "İstanbul",
  leadTimeDays: 42,
};

const base: Manufacturer = {
  orgId: "m1",
  name: "Test Örme",
  city: "Bursa",
  products: [{ description: "Penye tişört", hs6: "610910" }],
  fields: { aylik_kapasite: 12000, moq: 1000, termin_gun: 35, sertifikalar: ["OEKO_TEX"], teslim_sehirleri: ["tum_turkiye"] },
  trustScore: 80,
  identityVerified: true,
};
const m = (over: Partial<Manufacturer> & { fields?: Manufacturer["fields"] }): Manufacturer => ({
  ...base,
  ...over,
  fields: { ...base.fields, ...(over.fields ?? {}) },
});

describe("sert filtreler", () => {
  it("uygun üretici geçer", () => {
    expect(checkFilters(req, base)).toEqual({ pass: true, reasons: [] });
  });

  it("her ret okunur bir neden üretir", () => {
    expect(checkFilters(req, m({ fields: { aylik_kapasite: 3000 } })).reasons).toEqual(["Kapasite 3.000/ay < 5.000"]);
    expect(checkFilters(req, m({ fields: { moq: 10000 } })).reasons).toEqual(["Minimum sipariş 10.000 > 5.000"]);
    expect(checkFilters(req, m({ fields: { sertifikalar: ["ISO_9001"] } })).reasons).toEqual(["OEKO-TEX yok"]);
    expect(checkFilters(req, m({ fields: { termin_gun: 60 } })).reasons).toEqual(["Termin 60 gün > 42 gün"]);
    expect(checkFilters(req, m({ fields: { teslim_sehirleri: ["Bursa"] } })).reasons[0]).toMatch(/İstanbul için teslimat yok/);
    expect(checkFilters(req, m({ products: [{ description: "Havlu", hs6: "630260" }] })).reasons[0]).toMatch(/Ürün grubu uymuyor/);
  });

  it("şehir karşılaştırması Türkçe karakterden etkilenmez", () => {
    expect(checkFilters({ ...req, deliveryCity: "istanbul" }, m({ fields: { teslim_sehirleri: ["İstanbul"] } })).pass).toBe(true);
  });

  it("tek seferlik sipariş termin süresine yayılır", () => {
    expect(monthlyDemand({ ...req, period: "tek_seferlik", quantity: 10000, leadTimeDays: 60 })).toBe(5000);
  });
});

describe("eşleşme skoru S", () => {
  it("kapasite oranı 1,5-4 kat ideal, sınırda ve aşırı büyükte düşer", () => {
    expect(capacityFit(req, m({ fields: { aylik_kapasite: 10000 } }))).toBe(1);
    expect(capacityFit(req, m({ fields: { aylik_kapasite: 5000 } }))).toBeCloseTo(0.6);
    expect(capacityFit(req, m({ fields: { aylik_kapasite: 4000 } }))).toBe(0);
    expect(capacityFit(req, m({ fields: { aylik_kapasite: 40000 } }))).toBeCloseTo(0.8); // 8 kat
    expect(capacityFit(req, m({ fields: { aylik_kapasite: 80000 } }))).toBeCloseTo(0.6); // 16 kat, taban
  });

  it("formül ağırlıklarıyla hesaplanır", () => {
    const { score, components } = scoreMatch(req, { ...base, semanticSimilarity: 0.8 });
    expect(components).toEqual({ urun: 1, kapasite: 1, guven: 0.8, anlamsal: 0.8 });
    expect(score).toBe(Math.round((0.35 + 0.25 + 0.25 * 0.8 + 0.15 * 0.8) * 100));
  });

  it("güven skoru yüksek olan, diğer her şey eşitken üstte çıkar", () => {
    expect(scoreMatch(req, m({ trustScore: 90 })).score).toBeGreaterThan(scoreMatch(req, m({ trustScore: 40 })).score);
  });
});

describe("güven skoru G", () => {
  it("bileşenlerin ağırlıklı toplamı", () => {
    expect(trustScore({ identityVerified: true, consistency: 1, certValidity: 1, completeness: 1 })).toBe(100);
    expect(trustScore({ identityVerified: false, consistency: 0, certValidity: 0, completeness: 0 })).toBe(12);
  });

  it("profil doluluğu zorunlu alanlardan hesaplanır", () => {
    expect(profileCompleteness({ aylik_kapasite: 1, moq: 1, termin_gun: 1 })).toBe(0.5);
    expect(profileCompleteness({ aylik_kapasite: 1, moq: 1, termin_gun: 1, calisan_sayisi: 5, makine_parki: "x", sertifikalar: [] })).toBe(1);
  });
});
