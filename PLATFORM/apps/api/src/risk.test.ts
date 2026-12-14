import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { createDb, type DbHandle } from "./db/client";
import { conversations, messages, organizations, products, tradeConversations, users } from "./db/schema";
import { mockIntegrations } from "./integrations";
import { fold } from "./modules/catalog/search-engine";
import { MockLlm } from "./modules/ai/mock-llm";
import { featuresAt, orderExamples, orderTime, POST_ORDER, preOrder, type RiskRow } from "./modules/risk/features";
import { evaluateRisk, topCapture } from "./modules/risk/evaluate";
import { contributions, explain, fitLogReg, predictHeads, train } from "./modules/risk/model";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seed } from "./seed-data";
import { generateDataset } from "./synthetic/generate";

const now = Date.UTC(2026, 11, 5);
const rows: RiskRow[] = generateDataset().map((c, i) => ({ ...c, sellerOrgId: c.sellerKey, startedAt: new Date(now - c.daysAgo * 86_400_000 + (i % 97) * 60_000) }));

describe("risk özellikleri: sipariş anında bilinenle sınırlı", () => {
  it("sipariş öncesi dilimde teslim/iade mesajı yok, sipariş mesajıyla bitiyor", () => {
    for (const r of rows) {
      const pre = preOrder(r);
      expect(pre.some((m) => POST_ORDER.test(fold(m.text)))).toBe(false);
      if (r.facts.ordered) expect(pre[pre.length - 1]!.from).toBe("buyer");
    }
  });

  it("siparişin kendi sonucu ve gelecekteki kayıtlar özellikleri değiştirmiyor", () => {
    const target = rows.find((r) => r.facts.ordered && r.facts.returned)!;
    const at = orderTime(target);
    const base = featuresAt(target, rows, at).vector;
    // Sonucu tersine çevir, sonraki mesajları sil
    const flipped = { ...target, messages: preOrder(target), facts: { ...target.facts, returned: false, deliveredDays: 1 } };
    expect(featuresAt(flipped, rows.map((r) => (r === target ? flipped : r)), at).vector).toEqual(base);
    // Gelecekte aynı satıcıdan felaket siparişler eklemek bugünkü skoru etkilemez
    const future = rows
      .filter((r) => r.sellerOrgId === target.sellerOrgId && r.facts.ordered)
      .slice(0, 5)
      .map((r) => ({ ...r, startedAt: new Date(at + 86_400_000), facts: { ...r.facts, returned: true } }));
    expect(featuresAt(target, [...rows, ...future], at).vector).toEqual(base);
  });

  it("her sipariş bir örnek, sıralı", () => {
    const ex = orderExamples(rows);
    expect(ex.length).toBe(rows.filter((r) => r.facts.ordered && r.facts.deliveredDays != null).length);
    for (let i = 1; i < ex.length; i++) expect(ex[i]!.at).toBeGreaterThanOrEqual(ex[i - 1]!.at);
  });
});

describe("açıklanabilir model", () => {
  it("lojistik regresyon basit örüntüyü öğreniyor, katkılar logit'i veriyor", () => {
    const xs = Array.from({ length: 200 }, (_, i) => ({ olcuTeyit: i % 2, sohbetDisari: i % 5 === 0 ? 1 : 0 }) as any);
    const ys = xs.map((x: any, i: number) => (x.olcuTeyit ? i % 10 === 0 : i % 3 !== 0));
    const m = fitLogReg(xs, ys, ["olcuTeyit", "sohbetDisari"]);
    expect(m.weights[0]).toBeLessThan(-0.5);
    const model = { heads: { iade: m, gecikme: { ...m, weights: [0, 0], bias: -50 } }, baseRate: 0.5, trainedOn: 200 };
    const x = xs[3];
    const sum = contributions(model, x).filter((c) => c.head === "iade").reduce((s, c) => s + c.contribution, m.bias);
    expect(predictHeads(model, x).iade).toBeCloseTo(1 / (1 + Math.exp(-sum)), 6);
  });

  it("en riskli %20 ölçüsü: sabit tahmin tam %20 yakalar", () => {
    expect(topCapture([0.3, 0.3, 0.3, 0.3, 0.3], [true, false, false, false, false])).toBeCloseTo(0.2);
    expect(topCapture([0.9, 0.1, 0.1, 0.1, 0.1], [true, false, false, false, false])).toBe(1);
  });

  it("sorunlu satıcı + platform dışı teklif + teyitsiz ölçü → yüksek risk, nedeni ve önerisi var", () => {
    const ex = orderExamples(rows);
    const model = train(ex.map((e) => e.ctx.vector), ex.map((e) => e.y));
    const at = now + 86_400_000;
    const order = (seller: string, msgs: { from: "buyer" | "seller"; text: string }[]) =>
      explain(
        model,
        featuresAt(
          { sellerOrgId: seller, family: "kulp", productTitle: "Kulp 128 mm", quantity: 2000, unitPrice: 900, messages: msgs.map((m, i) => ({ ...m, at: i * 5 })), facts: { ordered: false, promisedDays: 7, deliveredDays: null, returned: false } },
          rows,
          at,
        ),
      );
    const risky = order("mh-ikitelli", [
      { from: "buyer", text: "2000 adet kulp lazım ölçüsü kaç" },
      { from: "seller", text: "standart ölçü abi herkes bunu alıyor" },
      { from: "seller", text: "whatsapp'tan yazsana numaram var" },
    ]);
    const safe = order("mh-kayseri-teker", [
      { from: "buyer", text: "2000 adet kulp lazım ölçüsü kaç" },
      { from: "seller", text: "selam fiyat 9,00 tl" },
      { from: "seller", text: "delik arası 128 mm, teyit için numune gönderebilirim" },
    ]);
    expect(risky.probability).toBeGreaterThan(safe.probability);
    expect(risky.iade).toBeGreaterThan(safe.iade * 2);
    expect(risky.level).toBe("yuksek");
    expect(risky.up.map((u) => u.feature)).toContain("sohbetDisari");
    expect(risky.actions.some((a) => /WhatsApp/.test(a))).toBe(true);
    expect(safe.down.map((d) => d.feature)).toContain("olcuTeyit");
  });
});

describe("zaman bölmeli doğrulama", () => {
  const v = evaluateRisk(rows);
  const get = (t: string, m: RegExp) => v.targets.find((x) => x.target === t)!.methods.find((x) => m.test(x.method))!;

  it("iade tahmininde sohbet sinyalli model karneden ve ortalamadan iyi", () => {
    expect(v.testOrders).toBeGreaterThan(100);
    expect(get("iade", /sohbet/).auc).toBeGreaterThan(0.7);
    expect(get("iade", /sohbet/).auc).toBeGreaterThan(get("iade", /^Karne/).auc);
    expect(get("iade", /sohbet/).auc).toBeGreaterThan(get("iade", /yalnızca/).auc);
  });

  it("sorunlu sipariş tahmini ortalamadan iyi; yüksek bant gerçekten daha sorunlu", () => {
    expect(get("problem", /sohbet/).auc).toBeGreaterThan(0.6);
    expect(get("problem", /sohbet/).skill).toBeGreaterThan(0);
    expect(get("problem", /^Ortalama/).top20Capture).toBeCloseTo(0.2);
    expect(v.highBand.orders).toBeGreaterThan(5);
    expect(v.highBand.problemRate).toBeGreaterThan(v.highBand.overallRate * 1.3);
  });
}, 60_000);

describe("risk uçları", () => {
  let handle: DbHandle;
  let app: FastifyInstance;
  let token = "";
  const call = async (url: string, payload?: unknown) => {
    const res = await app.inject({ method: payload ? "POST" : "GET", url, payload: payload as object | undefined, headers: { authorization: `Bearer ${token}` } });
    return { status: res.statusCode, body: res.json() as any };
  };
  const sellerId = async (key: string) => (await handle.db.select({ id: organizations.id }).from(organizations).where(eq(organizations.pspSubMerchantKey, `sm_demo_${key}`)))[0]!.id;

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

  it("verilmemiş siparişi puanlıyor, gerekçe ve öneriyle", async () => {
    const r = await call("/risk/siparis", {
      sellerOrgId: await sellerId("mh-ikitelli"),
      productTitle: "Kulp 128 mm",
      quantity: 2000,
      unitPrice: 900,
      promisedDays: 7,
      messages: [
        { from: "buyer", text: "2000 adet kulp lazım ölçüsü kaç" },
        { from: "seller", text: "whatsapp'tan yazsana, faturasız olursa %10 düşerim" },
      ],
    });
    expect(r.status).toBe(200);
    expect(r.body.level).toBe("yuksek");
    expect(r.body.up.length).toBeGreaterThan(0);
    expect(r.body.actions.length).toBeGreaterThan(0);
    expect(r.body.disclosure).toMatch(/üyelik paketi skoru etkilemez/);

    // Sohbet başlamadan: sohbet sinyalleri "olmadı" diye gerekçe yazılmaz, yalnızca ölçü teyidi eksikliği söylenir
    const noChat = await call("/risk/siparis", { sellerOrgId: await sellerId("mh-ikitelli"), productTitle: "Kulp 128 mm", quantity: 2000, unitPrice: 900 });
    const shown = [...noChat.body.up, ...noChat.body.down].map((f: any) => f.feature);
    expect(shown).not.toContain("sohbetDisari");
    expect(shown).not.toContain("pazarlikIndirim");
    expect(shown).not.toContain("saticiDeneyim");
    expect(noChat.body.up.find((f: any) => f.feature === "olcuTeyit")?.text ?? "").toMatch(/henüz/);
  }, 60_000);

  it("geçmiş sipariş, model ağırlıkları ve doğrulama", async () => {
    const [conv] = await handle.db.select({ id: tradeConversations.id }).from(tradeConversations).where(eq(tradeConversations.outcome, "RETURNED")).limit(1);
    const past = await call(`/risk/sohbet/${conv!.id}`);
    expect(past.status).toBe(200);
    expect(past.body).toMatchObject({ ordered: true, actual: { returned: true } });
    const m = await call("/risk/model");
    expect(m.body.heads.map((h: any) => h.head)).toEqual(["iade", "gecikme"]);
    const v = await call("/risk/dogrulama");
    expect(v.status).toBe(200);
    expect(v.body.targets).toHaveLength(3);
    expect(v.body.note).toMatch(/sentetik/);
    const noAuth = await app.inject({ method: "GET", url: "/risk/model" });
    expect(noAuth.statusCode).toBe(401);
  }, 120_000);

  it("canlı sohbette alıcıya sipariş riski: mesajlar ve yazılan adetle değişir", async () => {
    const seller = await sellerId("mh-ikitelli");
    const [product] = await handle.db.select({ id: products.id }).from(products).where(eq(products.sellerOrgId, seller)).limit(1);
    const conv = await call("/conversations", { sellerOrgId: seller, productId: product!.id });
    expect(conv.status).toBeLessThan(300);
    const id = conv.body.id as string;

    const first = await call(`/conversations/${id}/risk`);
    expect(first.status).toBe(200);
    if (!first.body.available) throw new Error(`risk kutusu kapalı: ${JSON.stringify(first.body)}`);
    expect(first.body.needsInput).toBe(false);
    expect(first.body.input.assumed.quantity).toBe(true);

    // Satıcı platform dışına çağırınca risk yükselir ve nedeni söylenir
    const [sellerConv] = await handle.db.select().from(conversations).where(eq(conversations.id, id));
    const [sellerUser] = await handle.db.select({ id: users.id }).from(users).where(eq(users.orgId, sellerConv!.sellerOrgId)).limit(1);
    await handle.db.insert(messages).values({ conversationId: id, senderUserId: sellerUser!.id, senderOrgId: sellerConv!.sellerOrgId, body: "whatsapp'tan yazsana, faturasız olursa %10 düşerim", rawBody: "whatsapp'tan yazsana, faturasız olursa %10 düşerim" });
    const after = await call(`/conversations/${id}/risk?adet=5000&termin=10`);
    expect(after.body.input).toMatchObject({ quantity: 5000, promisedDays: 10, assumed: { quantity: false } });
    expect(after.body.probability).toBeGreaterThan(first.body.probability);
    expect(after.body.up.map((u: any) => u.feature)).toContain("sohbetDisari");

    const bad = await call(`/conversations/${id}/risk?adet=-3`);
    expect(bad.status).toBe(400);
  }, 120_000);
});
