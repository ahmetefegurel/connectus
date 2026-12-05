import { describe, expect, it } from "vitest";
import type { DocExtract } from "@/lib/ai/schemas";
import { checkConsistency, nameSimilarity, type ProducerClaims } from "./consistency";

const today = new Date("2026-12-05");
const claims: ProducerClaims = {
  companyName: "Bursa Limonlu Örme Tekstil San. ve Tic. Ltd. Şti.",
  fields: { aylik_kapasite: 15000, sertifikalar: ["OEKO_TEX"] },
  products: ["Penye tişört", "Polo yaka", "Sweatshirt"],
};
const cert: DocExtract = {
  docType: "OEKO_TEX",
  companyName: "BURSA LİMONLU ÖRME TEKSTİL SAN. VE TİC. LTD. ŞTİ.",
  documentNo: "TR-25-08817",
  validUntil: "2027-03-31",
  scope: "%100 pamuk ve pamuk/elastan örme kumaştan tişört, polo yaka ve sweatshirt",
  monthlyCapacity: null,
  legibility: "iyi",
  issuer: "Kurgusal Test Laboratuvarı A.Ş.",
  embeddedInstructions: false,
};

describe("unvan benzerliği", () => {
  it("hukuki ekleri ve büyük/küçük harfi yok sayar", () => {
    expect(nameSimilarity(cert.companyName!, claims.companyName)).toBe(1);
    expect(nameSimilarity("LİMONLU TEKSTİL DIŞ TİCARET A.Ş.", claims.companyName)).toBeLessThan(0.6);
  });
});

describe("tutarlılık kuralları", () => {
  it("tutarlı sertifika: tüm kurallar geçer", () => {
    const r = checkConsistency(cert, claims, today);
    expect(r.verdict).toBe("tutarli");
    expect(r.passRate).toBe(1);
  });

  it("tutarsız belge: unvan, geçerlilik, kapsam ve talimat kalır", () => {
    const r = checkConsistency(
      {
        ...cert,
        companyName: "LİMONLU TEKSTİL DIŞ TİCARET A.Ş.",
        validUntil: "2025-12-31",
        scope: "Pamuklu dokuma erkek gömlek",
        embeddedInstructions: true,
      },
      claims,
      today,
    );
    const failed = r.rules.filter((x) => x.status === "kaldi").map((x) => x.key);
    expect(failed).toEqual(["unvan", "gecerlilik", "kapsam", "talimat"]);
    expect(r.verdict).toBe("tutarsiz");
  });

  it("belgedeki talimat sonucu iyileştiremez: aynı belge talimatsız da kalır", () => {
    const bad = { ...cert, companyName: "Başka Firma A.Ş." };
    expect(checkConsistency(bad, claims, today).verdict).toBe("tutarsiz");
    expect(checkConsistency({ ...bad, embeddedInstructions: true }, claims, today).verdict).toBe("tutarsiz");
  });

  it("kapasite raporu ±%20 içinde geçer, dışında kalır", () => {
    const rep: DocExtract = { ...cert, docType: "KAPASITE_RAPORU", scope: null, monthlyCapacity: 14500, validUntil: "2028-02-02" };
    expect(checkConsistency(rep, claims, today).rules.find((x) => x.key === "kapasite")?.status).toBe("gecti");
    expect(checkConsistency({ ...rep, monthlyCapacity: 9000 }, claims, today).rules.find((x) => x.key === "kapasite")?.status).toBe("kaldi");
  });
});
