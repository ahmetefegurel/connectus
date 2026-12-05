import { describe, expect, it } from "vitest";
import { heuristicRfq } from "./heuristic";

describe("kural tabanlı RFQ yedeği", () => {
  it("demo cümlesini çözer", () => {
    const r = heuristicRfq("Ayda 5.000 adet %100 pamuk baskılı basic tişört, OEKO-TEX sertifikalı, teslim İstanbul, 6 hafta.");
    expect(r).toMatchObject({
      urun: "tişört",
      miktar: 5000,
      birim: "adet",
      periyot: "aylik",
      sertifikalar: ["OEKO_TEX"],
      teslimSehri: "İstanbul",
      terminGun: 42,
      hsArama: "pamuklu örme tişört",
      eksikAlanlar: [],
      netlestirmeSorusu: null,
    });
  });

  it("'bin' ve gün kalıplarını çözer, eksik alanı sorar", () => {
    const r = heuristicRfq("10 bin adet polo yaka, 45 gün");
    expect(r.miktar).toBe(10000);
    expect(r.terminGun).toBe(45);
    expect(r.urun).toBe("polo yaka tişört");
    expect(r.eksikAlanlar).toEqual(["teslimSehri"]);
    expect(r.netlestirmeSorusu).toMatch(/hangi şehre/);
  });
});
