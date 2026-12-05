import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { createDb, type DbHandle } from "./db/client";
import { mockIntegrations } from "./integrations";
import { MockLlm } from "./modules/ai/mock-llm";
import { parseIntentRules, parseQuantity } from "./modules/karne/intent";
import { buildCards } from "./modules/karne/score";
import { auc, holdout, spearman, timeSplit } from "./modules/karne/validate";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seed } from "./seed-data";
import { generateDataset } from "./synthetic/generate";
import { qualityReport } from "./synthetic/quality";
import { MH_SELLERS } from "./synthetic/sellers";

describe("sentetik veri", () => {
  const data = generateDataset();

  it("tohumlu ve tekrarlanabilir", () => {
    expect(generateDataset({ total: 50, seed: 7 })).toEqual(generateDataset({ total: 50, seed: 7 }));
  });

  it("sonuç dağılımı araştırma aralıklarında, sızıntı yok, çeşitli", () => {
    const q = qualityReport(data);
    for (const o of Object.values(q.outcomes)) expect(o.ok).toBe(true);
    expect(q.returnShareOfOrders.ok).toBe(true);
    expect(q.leakage.ok).toBe(true);
    expect(q.diversity.nearDuplicateConversationShare).toBeLessThan(0.05);
    expect(q.coverage.sellers).toBe(MH_SELLERS.length);
  });

  it("sohbetlerden çıkan karne gizli karakteri geri buluyor", () => {
    const cards = buildCards(data.map((c) => ({ ...c, sellerOrgId: c.sellerKey })));
    const get = (k: string) => cards.get(k)!.metrics;
    // Sorunlu satıcı: platform dışına çeker, iadesi yüksek
    expect(get("mh-ikitelli").guven.value).toBeLessThan(get("mh-kayseri-teker").guven.value);
    expect(get("mh-ikitelli").sorunsuz.value).toBeLessThan(get("mh-kayseri-teker").sorunsuz.value);
    // Geç dönen ama sağlam satıcı
    expect(get("mh-siteler-mentese").hiz.value).toBeLessThan(get("mh-masko").hiz.value);
    // Çözüm üreten toptancı ve çeşitlilik
    expect(get("mh-masko").yaraticilik.value).toBeGreaterThan(get("mh-konya-levha").yaraticilik.value);
    expect(get("mh-masko").cesitlilik.value).toBeGreaterThan(get("mh-bursa-ray").cesitlilik.value);
    // Az verili satıcı "yeni" işaretli
    expect(cards.get("mh-gebze-teker")!.newSeller).toBe(true);
  });
});

describe("bağımsız doğrulama (gizli karakter kullanılmadan)", () => {
  const now = Date.UTC(2026, 11, 5);
  const rows = generateDataset().map((c) => ({ ...c, sellerOrgId: c.sellerKey, startedAt: new Date(now - c.daysAgo * 86_400_000) }));

  it("yardımcı ölçüler", () => {
    expect(auc([0.1, 0.2, 0.8, 0.9], [false, false, true, true])).toBe(1);
    expect(auc([0.5, 0.5], [true, false])).toBe(0.5);
    expect(spearman([1, 2, 3, 4], [10, 20, 30, 40])).toBeCloseTo(1);
    expect(spearman([1, 2, 3, 4], [4, 3, 2, 1])).toBeCloseTo(-1);
    const { train, test } = timeSplit(rows);
    expect(train.length + test.length).toBe(rows.length);
    // Her satıcıda eğitim sohbetleri test sohbetlerinden eski
    for (const s of MH_SELLERS) {
      const tr = train.filter((r) => r.sellerKey === s.key).map((r) => r.startedAt.getTime());
      const te = test.filter((r) => r.sellerKey === s.key).map((r) => r.startedAt.getTime());
      if (tr.length && te.length) expect(Math.max(...tr)).toBeLessThanOrEqual(Math.min(...te));
    }
  });

  it("eski sohbetlerden kurulan karne yeni dönemin sonuçlarını ortalamadan iyi ayırt ediyor", () => {
    const h = holdout(rows);
    expect(h.targets).toHaveLength(4);
    for (const t of h.targets) expect(t.auc).toBeGreaterThan(0.55);
    expect(h.targets.filter((t) => t.skill > 0).length).toBeGreaterThanOrEqual(3);
    expect(h.targets.reduce((s, t) => s + t.skill, 0)).toBeGreaterThan(0);
  });
});

describe("istek ayrıştırma", () => {
  it("adet biçimleri", () => {
    expect(parseQuantity("10000 tane teker")).toBe(10_000);
    expect(parseQuantity("10.000 adet")).toBe(10_000);
    expect(parseQuantity("10 bin teker")).toBe(10_000);
    expect(parseQuantity("on bin teker")).toBe(10_000);
    expect(parseQuantity("50 mm teker")).toBeNull();
  });

  it("esnaf dili → öncelikler", () => {
    const i = parseIntentRules("10000 tane A kalite mobilya tekeri istiyorum başım ağrımasın satıcıyla anlaşabileyim");
    expect(i).toMatchObject({ family: "teker", quantity: 10_000, quality: "A" });
    expect(i.priorities).toEqual(expect.arrayContaining(["sorunsuz", "kalite", "pazarlik"]));
    expect(i.weights.sorunsuz).toBeGreaterThan(i.weights.fiyat);
    expect(parseIntentRules("ucuz menteşe lazım acil").priorities).toEqual(expect.arrayContaining(["fiyat", "acil"]));
  });
});

describe("eşleştirme uçları", () => {
  let handle: DbHandle;
  let app: FastifyInstance;
  let token = "";
  const call = async (url: string, payload?: unknown) => {
    const res = await app.inject({ method: payload ? "POST" : "GET", url, payload: payload as object | undefined, headers: { authorization: `Bearer ${token}` } });
    return { status: res.statusCode, body: res.json() as any };
  };

  beforeAll(async () => {
    handle = await createDb();
    await seed(handle.db);
    app = await buildApp({ db: handle.db, integrations: mockIntegrations(), jwtSecret: "t", llm: new MockLlm() });
    token = (await app.inject({ method: "POST", url: "/auth/login", payload: { email: DEMO_ACCOUNTS.buyer, password: DEMO_PASSWORD } })).json().token;
  }, 120_000);
  afterAll(async () => {
    await app.close();
    await handle.close();
  });

  it("serbest metinden sıralı satıcı, neden, risk ve ilk mesaj", async () => {
    const r = await call("/karne/eslestir", { text: "10000 tane A kalite mobilya tekeri istiyorum başım ağrımasın satıcıyla anlaşabileyim" });
    expect(r.status).toBe(200);
    expect(r.body.intent).toMatchObject({ family: "teker", quantity: 10_000 });
    expect(r.body.results.length).toBeGreaterThanOrEqual(5);
    const names = r.body.results.map((x: any) => x.offer.sellerName);
    // Sorunlu satıcı ilk sıralarda olmamalı ve risk uyarısı taşımalı
    const ikitelli = r.body.results.find((x: any) => /İkitelli/.test(x.offer.sellerName));
    expect(names.indexOf(ikitelli.offer.sellerName)).toBeGreaterThan(2);
    expect(ikitelli.risks.some((k: any) => /WhatsApp/.test(k.text))).toBe(true);
    expect(r.body.results[0].reasons.length).toBeGreaterThan(0);
    expect(r.body.results[0].opening).toMatch(/10\.000 adet/);
    expect(r.body.baseline.length).toBeGreaterThan(0);
    expect(r.body.disclosure).toMatch(/Üyelik paketi bu sıralamayı etkilemez/);
  });

  it("değerlendirme: yönlendirme klasik aramadan ve rastgeleden iyi", async () => {
    const r = await call("/karne/degerlendirme");
    expect(r.status).toBe(200);
    expect(r.body.queries).toBeGreaterThan(50);
    expect(r.body.router.ndcg3).toBeGreaterThan(r.body.baseline.ndcg3);
    expect(r.body.router.ndcg3).toBeGreaterThan(r.body.random.ndcg3);
    expect(r.body.router.badPick).toBeLessThan(r.body.baseline.badPick);
  });

  it("doğrulama ucu: duyarlılık analizinde de klasik aramadan iyi ve kararlı", async () => {
    const r = await call("/karne/dogrulama");
    expect(r.status).toBe(200);
    expect(r.body.holdout.targets).toHaveLength(4);
    expect(r.body.prior.map((p: any) => p.strength)).toEqual([2, 6, 12, 25]);
    for (const p of r.body.prior) expect(p.ndcg3).toBeGreaterThan(0.9);
    const { truthShift, routerShift } = r.body.perturb;
    expect(truthShift.beatsBaseline).toBe(r.body.perturb.trials);
    expect(truthShift.hit1Min).toBeGreaterThan(truthShift.baselineHit1Avg);
    expect(routerShift.top1AgreementAvg).toBeGreaterThan(0.8);
  });

  it("satıcı kanıt paneli", async () => {
    const m = await call("/karne/eslestir", { text: "menteşe lazım" });
    const id = m.body.results[0].offer.sellerOrgId;
    const r = await call(`/karne/satici/${id}`);
    expect(r.status).toBe(200);
    expect(r.body.card.conversations).toBeGreaterThan(0);
    expect(r.body.examples.length).toBeGreaterThan(0);
  });
});
