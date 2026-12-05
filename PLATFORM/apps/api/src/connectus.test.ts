import { readFileSync } from "node:fs";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { createDb, type DbHandle } from "./db/client";
import { mockIntegrations } from "./integrations";
import { guessHs, keywordHs } from "./modules/hs/hs";
import { checkConsistency } from "./modules/match/consistency";
import { heuristicRfq } from "./modules/match/rfq-parse";
import { parseAnswer } from "./modules/profile/fields";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seed } from "./seed-data";

let handle: DbHandle;
let app: FastifyInstance;
const tok: Record<string, string> = {};
async function call(method: "GET" | "POST", url: string, who?: string, payload?: unknown) {
  const res = await app.inject({ method, url, payload: payload as object | undefined, headers: who ? { authorization: `Bearer ${tok[who]}` } : {} });
  return { status: res.statusCode, body: res.json() as any };
}
const png = (name: string) => `data:image/png;base64,${readFileSync(new URL(`../../web/public/ornek-belgeler/${name}`, import.meta.url)).toString("base64")}`;

beforeAll(async () => {
  handle = await createDb();
  await seed(handle.db);
  // Model yok: tüm ConnectUs özellikleri kural yedeğiyle çalışmalı
  app = await buildApp({ db: handle.db, integrations: mockIntegrations(), jwtSecret: "t", llm: null });
  for (const [k, email] of [["buyer", DEMO_ACCOUNTS.buyer], ["s1", DEMO_ACCOUNTS.seller1], ["ayse", DEMO_ACCOUNTS.seller3]] as const)
    tok[k] = (await call("POST", "/auth/login", undefined, { email, password: DEMO_PASSWORD })).body.token;
}, 90_000);
afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("saf fonksiyonlar", () => {
  it("HS: sandalye 9401, menteşe 8302, vida 7318", () => {
    expect(keywordHs("döşemeli ahşap sandalye")[0]!.code.slice(0, 4)).toBe("9401");
    expect(keywordHs("frenli mobilya menteşesi")[0]!.code).toBe("830210");
    expect(guessHs("Sunta Vidası 4x40 Sarı Galvaniz")).toBe("731812");
  });
  it("talep ayrıştırıcı: ölçüyü miktar sanmaz, belge/şehir/termin çıkarır", () => {
    const r = heuristicRfq("Otel restoranı için 120 adet döşemeli ahşap sandalye, E1 belgeli, 30 gün içinde Ankara'ya, adet 1.900 TL altı");
    expect(r).toMatchObject({ miktar: 120, birim: "adet", sertifikalar: ["E1"], teslimSehri: "Ankara", terminGun: 30, hedefBirimFiyatTl: 1900, kategoriSlug: "masa-sandalye" });
    expect(heuristicRfq("ayda 200.000 adet 4x40 sunta vidası").miktar).toBe(200000);
    expect(heuristicRfq("ayda 200.000 adet 4x40 sunta vidası").periyot).toBe("aylik");
  });
  it("profil cevabı ayrıştırıcı", () => {
    expect(parseAnswer("ayda 300 sandalye, en az 20 adet", ["aylik_kapasite", "moq"])).toMatchObject({ aylik_kapasite: 300, moq: 20 });
    expect(parseAnswer("E1 ve TSE var", ["sertifikalar"]).sertifikalar).toEqual(["E1", "TSE"]);
    expect(parseAnswer("yok", ["sertifikalar"]).sertifikalar).toEqual([]);
  });
  it("belgedeki talimat kararı değiştirmez", () => {
    const r = checkConsistency(
      { docType: "FSC", companyName: "Başka Firma A.Ş.", documentNo: null, validUntil: "2020-01-01", scope: "kapı", monthlyCapacity: null, legibility: "iyi", issuer: null, embeddedInstructions: true },
      { companyName: "Öztürk Ahşap Atölyesi", fields: {}, products: ["sandalye"] },
    );
    expect(r.verdict).toBe("tutarsiz");
    expect(r.rules.find((x) => x.key === "talimat")!.status).toBe("kaldi");
  });
});

describe("alıcı akışı (model yok → kural yedeği)", () => {
  let rfqId = "";
  it("serbest metinden form alanları ve HS", async () => {
    const r = await call("POST", "/ai/rfq-parse", "buyer", { text: "Otel restoranı için 200 adet döşemeli ahşap sandalye, E1 belgeli, 30 gün içinde Ankara'ya teslim, adet 1.900 TL altı" });
    expect(r.status).toBe(200);
    expect(r.body.source).toBe("kural");
    expect(r.body.form).toMatchObject({ quantity: 200, unit: "adet", deliveryCity: "Ankara", targetUnitPriceTl: 1900 });
    expect(r.body.form.hs6.slice(0, 4)).toBe("9401");
    expect(r.body.form.categoryId).toBeTruthy();
    const c = await call("POST", "/rfqs", "buyer", {
      title: r.body.form.title,
      categoryId: r.body.form.categoryId,
      quantity: 200,
      unit: "adet",
      targetUnitPrice: 190000,
      deliveryCity: "Ankara",
      neededBy: r.body.form.neededBy,
      hs6: r.body.form.hs6,
      specs: r.body.form.specs,
    });
    expect(c.status).toBe(201);
    rfqId = c.body.id;
  });

  it("eşleşenler S skoruyla, elenenler okunur nedenle", async () => {
    const r = await call("GET", `/rfqs/${rfqId}/matches`, "buyer");
    expect(r.status).toBe(200);
    const names = r.body.matches.map((m: any) => m.name);
    expect(names).toContain("Demir Ahşap Mobilya San. Ltd. Şti.");
    expect(names).not.toContain("İnegöl Meşe Mobilya Sanayi Ltd. Şti.");
    const inegol = r.body.rejected.find((x: any) => x.name.startsWith("İnegöl Meşe"));
    expect(inegol.reasons.join(" ")).toContain("E1");
    const demir = r.body.matches.find((m: any) => m.name.startsWith("Demir"));
    expect(demir.trustScore).toBeGreaterThan(80);
    expect(demir.verifiedDocs).toContain("E1");
    expect((await call("GET", `/rfqs/${rfqId}/matches`, "s1")).status).toBe(403);
  });

  it("satıcı talep listesinde uygunluk skoru görür", async () => {
    const r = await call("GET", "/seller/rfqs", "s1");
    const row = r.body.find((x: any) => x.id === rfqId);
    expect(row.fit.pass).toBe(true);
    expect(row.fit.score).toBeGreaterThan(50);
  });

  it("karşılaştırma, denetim ve pazarlık", async () => {
    const seeded = (await call("GET", "/rfqs/mine", "buyer")).body.find((x: any) => x.quoteCount > 0);
    const cmp = await call("POST", "/ai/compare", "buyer", { rfqId: seeded.id });
    expect(cmp.status).toBe(200);
    expect(cmp.body.rows.length).toBeGreaterThanOrEqual(2);
    expect(cmp.body.rows.map((x: any) => x.id)).toContain(cmp.body.report.oneri.id);
    const det = (await call("GET", `/rfqs/${seeded.id}`, "buyer")).body;
    const cheap = det.quotes[0];
    const neg = await call("POST", "/ai/negotiate", "buyer", { rfqId: seeded.id, quoteId: cheap.id });
    expect(neg.status).toBe(200);
    expect(neg.body.numbers.counter).toBeLessThanOrEqual(cheap.unitPrice);
    expect(neg.body.report.mesaj).toContain("Al Götür");
    const vet = await call("POST", "/ai/vet", "buyer", { sellerOrgId: cheap.sellerOrgId });
    expect(vet.status).toBe(200);
    expect(vet.body.checks.length).toBeGreaterThan(2);
  });
});

describe("üretici akışı: Ayşe profilini tamamlar, belge yükler, güveni artar", () => {
  it("profil asistanı (kural) alanları doldurur ve bitirir", async () => {
    const before = (await call("GET", "/seller/capability", "ayse")).body;
    expect(before.missing.length).toBe(6);
    const g0 = before.trust.score;
    const msgs: { role: "user" | "assistant"; content: string }[] = [];
    let asked: string[] = [];
    const open = await call("POST", "/seller/profile-assistant", "ayse", { messages: [] });
    msgs.push({ role: "assistant", content: open.body.reply });
    asked = open.body.asked;
    for (const t of ["Ayda 300 sandalye yapabiliyoruz, en az 20 adet alırız", "21 gün", "14 kişiyiz, 1 CNC router, 2 şerit testere var", "E1 belgemiz var"]) {
      msgs.push({ role: "user", content: t });
      const r = await call("POST", "/seller/profile-assistant", "ayse", { messages: msgs, asked });
      expect(r.status).toBe(200);
      msgs.push({ role: "assistant", content: r.body.reply });
      asked = r.body.asked;
      if (t === "E1 belgemiz var") {
        expect(r.body.finished).toBe(true);
        expect(r.body.trust.score).toBeGreaterThan(g0);
      }
    }
  });

  it("demo belgeleri: tutarlı belge G'yi artırır, tutarsız belge yakalanır", async () => {
    const e1 = await call("POST", "/seller/ai-documents", "ayse", { fileName: "1-e1-belgesi-ozturk.png", dataUrl: png("1-e1-belgesi-ozturk.png") });
    expect(e1.status).toBe(201);
    expect(e1.body.source).toBe("kayit");
    expect(e1.body.document.consistency.verdict).toBe("tutarli");
    expect(e1.body.trustAfter.score).toBeGreaterThan(e1.body.trustBefore);
    const cap = await call("POST", "/seller/ai-documents", "ayse", { fileName: "2-kapasite-raporu-ozturk.png", dataUrl: png("2-kapasite-raporu-ozturk.png") });
    expect(cap.body.document.consistency.rules.find((r: any) => r.key === "kapasite").status).toBe("gecti");
    const bad = await call("POST", "/seller/ai-documents", "ayse", { fileName: "3-tutarsiz-belge.png", dataUrl: png("3-tutarsiz-belge.png") });
    expect(bad.body.document.consistency.verdict).toBe("tutarsiz");
  });

  it("fırsatlar, profil sağlığı ve teklif asistanı", async () => {
    const opp = await call("GET", "/seller/ai/opportunities", "s1");
    expect(opp.status).toBe(200);
    expect(opp.body.fitting.length).toBeGreaterThan(0);
    const health = await call("GET", "/seller/ai/health", "ayse");
    expect(health.body.actions.length).toBeGreaterThan(0);
    const sug = await call("POST", "/seller/ai/offer-suggest", "s1", { rfqId: opp.body.fitting[0].id });
    expect(sug.status).toBe(200);
    expect(sug.body.note.length).toBeGreaterThan(10);
  });

  it("şeffaflık paneli kural yedeği çağrılarını listeler", async () => {
    const r = await call("GET", "/ai/runs", "buyer");
    expect(r.body.runs.length).toBeGreaterThan(0);
    expect(r.body.totals.ruleCalls).toBeGreaterThan(0);
  });
});
