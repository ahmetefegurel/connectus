import { describe, expect, it } from "vitest";
import { parseAnswer } from "./answer-parser";
import { missingRequired, nextQuestion } from "./fields";

describe("sıradaki soru", () => {
  it("önce kapasite ve MOQ, doldukça ilerler, hepsi doluysa null", () => {
    expect(nextQuestion({})?.fields).toEqual(["aylik_kapasite", "moq"]);
    expect(nextQuestion({ aylik_kapasite: 1, moq: 1 })?.fields).toEqual(["termin_gun"]);
    expect(
      nextQuestion({
        aylik_kapasite: 1, moq: 1, termin_gun: 1, calisan_sayisi: 1, makine_parki: "x",
        sertifikalar: [], ihracat_ulkeleri: [], reddedilen_isler: "yok",
      }),
    ).toBeNull();
  });

  it("boş sertifika listesi dolu sayılır", () => {
    expect(missingRequired({ aylik_kapasite: 1, moq: 1, termin_gun: 1, calisan_sayisi: 1, makine_parki: "x", sertifikalar: [] })).toEqual([]);
  });
});

describe("kural tabanlı cevap ayrıştırıcı (ajan yedeği)", () => {
  it("demo cevabı 1: kapasite, MOQ, termin", () => {
    expect(parseAnswer("Ayda 15 bin adet çıkarıyoruz, en az 1.000 adet alıyoruz, termin genelde 30 gün.")).toEqual({
      aylik_kapasite: 15000,
      moq: 1000,
      termin_gun: 30,
    });
  });

  it("demo cevabı 2: çalışan, makine, sertifika", () => {
    expect(parseAnswer("40 kişiyiz, 18 overlok 8 reçme makinemiz var, OEKO-TEX sertifikamız var.")).toEqual({
      calisan_sayisi: 40,
      makine_parki: "18 overlok, 8 reçme",
      sertifikalar: ["OEKO_TEX"],
    });
  });

  it("tek sayılık cevabı sorulan alana yazar", () => {
    expect(parseAnswer("45", ["termin_gun"])).toEqual({ termin_gun: 45 });
    expect(parseAnswer("yok", ["sertifikalar"])).toEqual({ sertifikalar: [] });
  });
});
