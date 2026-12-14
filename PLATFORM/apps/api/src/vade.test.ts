import { and, eq, gte } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { createDb, type DbHandle } from "./db/client";
import { organizations, productVariants, products } from "./db/schema";
import { mockIntegrations } from "./integrations";
import { MockLlm } from "./modules/ai/mock-llm";
import { buyerLimit, orderDecision, vadeOffer, VADE_POLICY, type BuyerHistory, type OrderForVade } from "./modules/vade/policy";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seed } from "./seed-data";

const fresh: BuyerHistory = { verified: true, completedOrders: 0, completedVolume: 0, disputes: 0, unpaidCheckouts: 0 };
const order = (level: "dusuk" | "orta" | "yuksek", gross: number, name: string = level): OrderForVade => ({
  sellerId: name,
  sellerName: name,
  gross,
  risk: { probability: level === "yuksek" ? 0.45 : level === "orta" ? 0.27 : 0.15, level, levelLabel: level, baseRate: 0.2, actions: [] },
});

describe("vadeli alım kuralları", () => {
  it("doğrulanmamış alıcıya ve çok ödenmemiş ödemesi olana vade açılmaz", () => {
    expect(buyerLimit({ ...fresh, verified: false }).blocker).toMatch(/doğrulanmadan/);
    expect(buyerLimit({ ...fresh, unpaidCheckouts: 3 }).blocker).toMatch(/süresi doldu/);
    const o = vadeOffer({ ...fresh, verified: false }, [order("dusuk", 10_000_00)]);
    expect(o.eligible).toBe(false);
    expect(o.terms.every((t) => !t.available)).toBe(true);
    expect(o.payNow).toBe(o.amount);
  });

  it("limit geçmişle artar, itiraz ve ödenmeyen ödemeyle düşer", () => {
    const base = buyerLimit(fresh).limit;
    expect(base).toBe(VADE_POLICY.starterLimit);
    const good = buyerLimit({ ...fresh, completedOrders: 8, completedVolume: 200_000_00 }).limit;
    expect(good).toBe(VADE_POLICY.starterLimit + 100_000_00);
    expect(buyerLimit({ ...fresh, completedOrders: 8, completedVolume: 200_000_00, disputes: 2 }).limit).toBeLessThan(good);
    expect(buyerLimit({ ...fresh, completedOrders: 8, completedVolume: 200_000_00, unpaidCheckouts: 1 }).limit).toBeLessThan(good);
    expect(buyerLimit({ ...fresh, completedOrders: 999, completedVolume: 1e12 }).limit).toBe(VADE_POLICY.maxLimit);
  });

  it("sipariş riski: yüksek peşin, orta en fazla 30 gün, düşük serbest", () => {
    expect(orderDecision(order("yuksek", 1)).decision).toBe("pesin");
    expect(orderDecision(order("orta", 1)).decision).toBe("kisa_vade");
    expect(orderDecision(order("dusuk", 1)).decision).toBe("vade");

    const veteran = { ...fresh, completedOrders: 10, completedVolume: 500_000_00 };
    const mixed = vadeOffer(veteran, [order("dusuk", 20_000_00, "a"), order("yuksek", 15_000_00, "b")]);
    expect(mixed.financed).toBe(20_000_00);
    expect(mixed.payNow).toBe(15_000_00);
    expect(mixed.terms.filter((t) => t.available).map((t) => t.days)).toEqual([30, 60, 90]);

    const withMid = vadeOffer(veteran, [order("dusuk", 20_000_00, "a"), order("orta", 5_000_00, "c")]);
    expect(withMid.maxDays).toBe(30);
    expect(withMid.terms.filter((t) => t.available).map((t) => t.days)).toEqual([30]);
  });

  it("uzun vade geçmiş ister; limit aşılırsa fazlası peşin; vade farkı süreyle orantılı", () => {
    const o = vadeOffer(fresh, [order("dusuk", 40_000_00)], new Date("2026-12-14T08:00:00Z"));
    expect(o.financed).toBe(VADE_POLICY.starterLimit);
    expect(o.payNow).toBe(40_000_00 - VADE_POLICY.starterLimit);
    expect(o.limitReasons.some((r) => /limitinizi aşıyor/.test(r.text))).toBe(true);
    const [t30, t60, t90] = o.terms;
    expect(t30!.available).toBe(true);
    expect(t60!.available).toBe(false);
    expect(t60!.reason).toMatch(/3 tamamlanmış sipariş/);
    expect(t90!.available).toBe(false);
    expect(t30!.fee).toBe(Math.round(VADE_POLICY.starterLimit * VADE_POLICY.monthlyRate));
    expect(t90!.fee).toBe(3 * t30!.fee);
    expect(t30!.dueDate).toBe("2027-01-13");
  });
});

describe("vadeli alım ucu", () => {
  let handle: DbHandle;
  let app: FastifyInstance;
  let token = "";
  const call = async (url: string, payload: unknown, tok = token) => {
    const res = await app.inject({ method: "POST", url, payload: payload as object, headers: { authorization: `Bearer ${tok}` } });
    return { status: res.statusCode, body: res.json() as any };
  };
  /** Satıcının stokta olan ilk ürününden en az sipariş miktarı kadar */
  const cartLine = async (sellerKey: string) => {
    const [seller] = await handle.db.select({ id: organizations.id }).from(organizations).where(eq(organizations.pspSubMerchantKey, `sm_demo_${sellerKey}`));
    const [row] = await handle.db
      .select({ variantId: productVariants.id, moq: products.moqPacks })
      .from(productVariants)
      .innerJoin(products, eq(productVariants.productId, products.id))
      .where(and(eq(products.sellerOrgId, seller!.id), eq(products.status, "ACTIVE"), gte(productVariants.stockPacks, products.moqPacks)))
      .limit(1);
    return { variantId: row!.variantId, packs: row!.moq };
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

  it("sepet için limit, vadeler ve satıcı başına risk kararı döner", async () => {
    const r = await call("/vade/teklif", { items: [await cartLine("mh-ikitelli"), await cartLine("mh-kayseri-teker")] });
    expect(r.status).toBe(200);
    expect(r.body.orders).toHaveLength(2);
    expect(r.body.terms.map((t: any) => t.days)).toEqual([30, 60, 90]);
    const byLevel = Object.fromEntries(r.body.orders.map((o: any) => [o.risk.level, o.decision]));
    for (const [level, decision] of Object.entries(byLevel)) expect(decision).toBe(level === "yuksek" ? "pesin" : level === "orta" ? "kisa_vade" : "vade");
    const ikitelli = r.body.orders.find((o: any) => /İkitelli/.test(o.sellerName));
    const kayseri = r.body.orders.find((o: any) => o !== ikitelli);
    expect(ikitelli.risk.probability).toBeGreaterThan(kayseri.risk.probability);
    expect(r.body.financed + r.body.payNow).toBe(r.body.amount);
    expect(r.body.note).toMatch(/Erken öderseniz vade farkı/);
  }, 120_000);

  it("yalnızca alıcı hesabı", async () => {
    const seller = (await app.inject({ method: "POST", url: "/auth/login", payload: { email: DEMO_ACCOUNTS.seller1, password: DEMO_PASSWORD } })).json().token;
    const r = await call("/vade/teklif", { items: [await cartLine("mh-kayseri-teker")] }, seller);
    expect(r.status).toBe(403);
  });
});
