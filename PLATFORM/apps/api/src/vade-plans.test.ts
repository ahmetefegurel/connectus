import { and, eq, gte } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { createDb, type DbHandle } from "./db/client";
import { auditLog, ledgerEntries, orders, organizations, products, productVariants, users, vadePlans } from "./db/schema";
import { DEV_WEBHOOK_SECRET, mockIntegrations } from "./integrations";
import { signBody } from "./integrations/signing";
import { allocateFinanced } from "./modules/vade/offer";
import { daysToDue, payoff } from "./modules/vade/plans";
import { buyerLimit, VADE_POLICY } from "./modules/vade/policy";
import { cancelBySeller } from "./modules/trade/service";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seed } from "./seed-data";

const DAY = 86_400_000;
const ADDR = { fullName: "Kerem Yıldırım", phone: "05000000101", city: "İstanbul", district: "Başakşehir", line: "İkitelli OSB 1. Cadde No: 5" };

describe("vade geri ödeme hesabı", () => {
  const start = new Date("2026-12-14T09:00:00Z");
  const plan = { financed: 20_000_00, fee: 700_00, principalReduced: 0, termDays: 30, startAt: start, dueDate: new Date(start.getTime() + 30 * DAY) };
  const at = (days: number) => new Date(start.getTime() + days * DAY);

  it("erken ödemede vade farkı gün bazında düşer, en az 15 günlük fark alınır", () => {
    expect(payoff(plan, at(3))).toMatchObject({ principal: 20_000_00, fee: 350_00, saved: 350_00, lateFee: 0, total: 20_350_00 });
    expect(payoff(plan, at(21)).fee).toBe(490_00);
    expect(payoff(plan, at(30))).toMatchObject({ fee: 700_00, saved: 0, total: 20_700_00 });
  });

  it("gecikmede kalan anaparaya günlük gecikme faizi işler", () => {
    const p = payoff(plan, at(40.5));
    expect(p.daysLate).toBe(10);
    expect(p.lateFee).toBe(Math.round(20_000_00 * VADE_POLICY.collection.lateDailyRate * 10));
    expect(p.total).toBe(20_700_00 + p.lateFee);
  });

  it("iadeyle düşen anapara vade farkını da orantılı düşürür", () => {
    expect(payoff({ ...plan, principalReduced: 5_000_00 }, at(30))).toMatchObject({ principal: 15_000_00, fee: 525_00 });
  });

  it("vade gününe kalan gün ve vadeli tutarın siparişlere dağılımı", () => {
    expect(daysToDue(at(30), at(23))).toBe(7);
    expect(daysToDue(at(30), at(29.5))).toBe(1);
    expect(daysToDue(at(30), at(33))).toBe(-3);
    const m = allocateFinanced(
      [
        { sellerId: "a", gross: 30_000_00, decision: "vade" },
        { sellerId: "b", gross: 9_000_00, decision: "pesin" },
        { sellerId: "c", gross: 10_000_00, decision: "kisa_vade" },
      ],
      25_000_00,
    );
    expect(m.get("b")).toBeUndefined();
    expect(m.get("a")! + m.get("c")!).toBe(25_000_00);
    expect(m.get("a")).toBe(18_750_00);
  });

  it("limit: açık vade düşer, gecikme vadeyi kapatır, zamanında ödeme artırır", () => {
    const h = { verified: true, completedOrders: 0, completedVolume: 0, disputes: 0, unpaidCheckouts: 0 };
    const v = { outstanding: 0, overdue: 0, overdueAmount: 0, collection: 0, paidOnTime: 0, paidLate: 0 };
    expect(buyerLimit({ ...h, vade: { ...v, outstanding: 10_000_00 } })).toMatchObject({ limit: 25_000_00, available: 15_000_00 });
    expect(buyerLimit({ ...h, vade: { ...v, overdue: 1, overdueAmount: 8_000_00 } }).blocker).toMatch(/Vadesi geçmiş 8\.000 TL/);
    expect(buyerLimit({ ...h, vade: { ...v, collection: 1 } }).blocker).toMatch(/tahsilata devredilmiş/);
    expect(buyerLimit({ ...h, vade: { ...v, paidOnTime: 2 } }).limit).toBe(30_000_00);
    expect(buyerLimit({ ...h, vade: { ...v, paidLate: 1 } }).limit).toBe(20_000_00);
  });
});

describe("vadeli alım uçtan uca", () => {
  let handle: DbHandle;
  let app: FastifyInstance;
  let integrations: ReturnType<typeof mockIntegrations>;
  let t = new Date("2026-12-14T09:00:00Z");
  const clock = { now: () => new Date(t) };
  const advance = (days: number) => (t = new Date(t.getTime() + days * DAY));
  const tok: Record<string, string> = {};
  async function call(method: "GET" | "POST", url: string, who: string, payload?: unknown, headers: Record<string, string> = {}) {
    const res = await app.inject({ method, url, payload: payload as object | undefined, headers: { authorization: `Bearer ${tok[who]}`, ...headers } });
    return { status: res.statusCode, body: res.json() as any };
  }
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
  const plans = () => call("GET", "/vade/planlar", "buyer");
  const runJob = () => call("POST", "/admin/vade/calistir", "ops");
  /** Vadeli sipariş ver; peşin kısım varsa havale geldi say */
  async function buyWithVade(days = 30) {
    const items = [await cartLine("mh-kayseri-teker")];
    const offer = (await call("POST", "/vade/teklif", "buyer", { items })).body;
    const r = await call("POST", "/checkout", "buyer", { items, method: "BANK_TRANSFER", installments: 1, shippingAddress: ADDR, vade: { days } });
    expect(r.status).toBe(201);
    if (!r.body.paid) expect((await call("POST", `/dev/psp/complete/${r.body.checkoutId}`, "buyer")).status).toBe(200);
    const [plan] = await handle.db.select().from(vadePlans).where(eq(vadePlans.checkoutId, r.body.checkoutId));
    return { offer, checkout: r.body, plan: plan! };
  }

  beforeAll(async () => {
    handle = await createDb();
    await seed(handle.db);
    integrations = mockIntegrations();
    app = await buildApp({ db: handle.db, integrations, jwtSecret: "t", llm: null, clock, enableDevRoutes: true });
    for (const [k, email] of [
      ["ops", DEMO_ACCOUNTS.admin],
      ["buyer", DEMO_ACCOUNTS.buyer],
      ["s1", DEMO_ACCOUNTS.seller1],
    ] as const)
      tok[k] = (await app.inject({ method: "POST", url: "/auth/login", payload: { email, password: DEMO_PASSWORD } })).json().token;
  }, 120_000);
  afterAll(async () => {
    await app.close();
    await handle.close();
  });

  it("taksitli kartla vadeli alım birleşmez; seçilemeyen vade reddedilir", async () => {
    const items = [await cartLine("mh-kayseri-teker")];
    const base = { items, installments: 3, shippingAddress: ADDR };
    expect((await call("POST", "/checkout", "buyer", { ...base, method: "CARD_INSTALLMENT", vade: { days: 30 } })).body.code).toBe("VADE_METHOD");
    expect((await call("POST", "/checkout", "buyer", { ...base, installments: 1, method: "CARD", vade: { days: 90 } })).body.code).toBe("VADE_TERM");
  }, 60_000);

  it("vadeli sipariş: ortak vadeli kısmı öder, sipariş kesinleşir, limit açık vade kadar düşer", async () => {
    const { offer, checkout, plan } = await buyWithVade(30);
    expect(checkout.financed).toBe(offer.financed);
    expect(checkout.charge.total).toBe(offer.payNow);
    expect(plan.status).toBe("ACTIVE");
    expect(plan.financed).toBe(offer.financed);
    expect(plan.fee).toBe(offer.terms[0].fee);
    expect(plan.dueDate!.getTime() - plan.startAt!.getTime()).toBe(30 * DAY);
    expect(Object.values(plan.allocations).reduce((s, a) => s + a.financed, 0)).toBe(plan.financed);
    expect(integrations.financing.calls.some((c) => c.op === "fund")).toBe(true);
    const os = await handle.db.select().from(orders).where(eq(orders.checkoutId, checkout.checkoutId));
    expect(os.every((o) => o.status === "PAID_HELD")).toBe(true);
    // Emanete alıcının peşin kısmı ve ortağın vadeli kısmı birlikte girer: toplam sipariş tutarı
    const escrow = await handle.db.select().from(ledgerEntries).where(eq(ledgerEntries.account, "PSP_ESCROW"));
    expect(escrow.reduce((s, e) => s + e.debit, 0)).toBe(os.reduce((s, o) => s + o.gross, 0));
    const after = (await call("POST", "/vade/teklif", "buyer", { items: [await cartLine("mh-kayseri-teker")] })).body;
    expect(after.outstanding).toBe(plan.financed);
    expect(after.available).toBe(after.limit - plan.financed);
    // Satıcı siparişin vadeli olduğunu görür, ödemesi etkilenmez; alıcının vade durumu satıcıya açılmaz
    const sellerUser = await handle.db.query.users.findFirst({ where: eq(users.orgId, os[0]!.sellerOrgId) });
    const sTok = (await app.inject({ method: "POST", url: "/auth/login", payload: { email: sellerUser!.email, password: DEMO_PASSWORD } })).json().token;
    const sv = (await app.inject({ method: "GET", url: `/orders/${os[0]!.id}`, headers: { authorization: `Bearer ${sTok}` } })).json();
    expect(sv.vade).toEqual({ termDays: 30, financed: plan.allocations[os[0]!.id]!.financed });
    expect((await call("GET", `/orders/${os[0]!.id}`, "buyer")).body.vade.status).toBe("ACTIVE");
  }, 120_000);

  it("hatırlatmalar takvime göre, gecikmede vade kapanır ve gecikme faizi işler", async () => {
    const id = (await plans()).body.plans[0].id;
    advance(23);
    expect((await runJob()).body.reminders).toBe(1);
    expect((await runJob()).body.reminders).toBe(0);
    advance(6);
    await runJob();
    let p = (await plans()).body.plans.find((x: any) => x.id === id);
    expect(p.reminders.map((r: any) => r.kind)).toEqual(["vade_1_gun_once", "vade_7_gun_once"]);
    expect(p.reminders[1].text).toMatch(/7 gün sonra/);
    advance(2.5);
    const j = (await runJob()).body;
    expect(j.overdue).toBe(1);
    p = (await plans()).body.plans.find((x: any) => x.id === id);
    expect(p.status).toBe("OVERDUE");
    expect(p.reminders[0].kind).toBe("gecikme_1_gun");
    expect(p.payoff.lateFee).toBeGreaterThan(0);
    const offer = (await call("POST", "/vade/teklif", "buyer", { items: [await cartLine("mh-kayseri-teker")] })).body;
    expect(offer.eligible).toBe(false);
    expect(offer.blocker).toMatch(/Vadesi geçmiş/);
    expect((await call("GET", "/admin/ozet", "ops")).body.vadeLate).toBe(1);
    const port = (await call("GET", "/admin/vade", "ops")).body;
    expect(port.summary.overdue).toBe(1);
    expect(port.plans[0].buyer.name).toBeTruthy();
  }, 60_000);

  it("geri ödeme: ortak IBAN verir, yanlış tutar ve imzasız bildirim reddedilir, doğru bildirim planı kapatır", async () => {
    const id = (await plans()).body.plans[0].id;
    const start = await call("POST", `/vade/planlar/${id}/odeme`, "buyer");
    expect(start.body.iban).toMatch(/^TR/);
    const amount = start.body.amount;
    expect(start.body.breakdown.lateFee).toBeGreaterThan(0);
    const body = { event: "repayment.succeeded", planId: id, amount };
    expect((await call("POST", "/webhooks/finansman", "buyer", body)).status).toBe(401);
    // Eski sabit anahtar artık geçmez: imza gövdenin HMAC'i olmalı
    expect((await call("POST", "/webhooks/finansman", "buyer", body, { "x-partner-signature": DEV_WEBHOOK_SECRET })).status).toBe(401);
    const sign = (b: object) => ({ "x-partner-signature": signBody(DEV_WEBHOOK_SECRET, JSON.stringify(b)) });
    const short = { ...body, amount: amount - 1 };
    expect((await call("POST", "/webhooks/finansman", "buyer", short, sign(short))).status).toBe(409);
    // Gövde değişirse eski imza tutmaz
    expect((await call("POST", "/webhooks/finansman", "buyer", body, sign(short))).status).toBe(401);
    const ok = await call("POST", "/webhooks/finansman", "buyer", body, sign(body));
    expect(ok.body).toMatchObject({ alreadyProcessed: false, onTime: false });
    expect((await call("POST", "/webhooks/finansman", "buyer", body, sign(body))).body.alreadyProcessed).toBe(true);
    const s = (await plans()).body.summary;
    expect(s).toMatchObject({ open: 0, paidLate: 1 });
    const offer = (await call("POST", "/vade/teklif", "buyer", { items: [await cartLine("mh-kayseri-teker")] })).body;
    expect(offer.eligible).toBe(true);
    expect(offer.limitReasons.some((r: any) => /geç ödenmiş/.test(r.text))).toBe(true);
  }, 60_000);

  it("erken ödeme vade farkından tasarruf ettirir ve limiti artırır", async () => {
    const { plan } = await buyWithVade(30);
    advance(5);
    const r = await call("POST", `/admin/vade/${plan.id}/odendi`, "ops");
    expect(r.body.onTime).toBe(true);
    expect(r.body.saved).toBe(plan.fee - Math.round((plan.fee * 15) / 30));
    const offer = (await call("POST", "/vade/teklif", "buyer", { items: [await cartLine("mh-kayseri-teker")] })).body;
    expect(offer.limitReasons.some((x: any) => /Zamanında ödenen 1 vadeli alım/.test(x.text))).toBe(true);
  }, 120_000);

  it("satıcı iptal ederse iade önce vadeli borçtan düşer", async () => {
    const { plan, checkout } = await buyWithVade(30);
    const [o] = await handle.db.select().from(orders).where(eq(orders.checkoutId, checkout.checkoutId));
    const seller = await handle.db.query.users.findFirst({ where: eq(users.orgId, o!.sellerOrgId) });
    await cancelBySeller(app.ctx, { userId: seller!.id, orgId: o!.sellerOrgId }, o!.id, "Stok hatası");
    const [after] = await handle.db.select().from(vadePlans).where(eq(vadePlans.id, plan.id));
    expect(after!.principalReduced).toBe(plan.allocations[o!.id]!.financed);
    expect(after!.status).toBe("CLOSED");
    const lines = await handle.db.select().from(ledgerEntries).where(eq(ledgerEntries.orderId, o!.id));
    expect(lines.find((l) => l.account === "VADE_PARTNER_REFUND")?.credit).toBe(plan.allocations[o!.id]!.financed);
    expect(lines.find((l) => l.account === "BUYER_REFUND")?.credit ?? 0).toBe(o!.gross - plan.allocations[o!.id]!.financed);
  }, 120_000);

  it("30 gün gecikme tahsilata devreder; demo uçları yalnızca operasyon ve geliştirmede", async () => {
    const { plan } = await buyWithVade(30);
    const r = await call("POST", `/admin/vade/${plan.id}/ileri-sar`, "ops", { days: 61 });
    expect(r.body.collection).toBe(1);
    const [after] = await handle.db.select().from(vadePlans).where(eq(vadePlans.id, plan.id));
    expect(after!.status).toBe("COLLECTION");
    expect(after!.reminders.at(-1)!.kind).toBe("tahsilat");
    expect((await handle.db.select().from(auditLog).where(eq(auditLog.action, "VADE_COLLECTION"))).length).toBe(1);
    expect((await call("POST", "/vade/teklif", "buyer", { items: [await cartLine("mh-kayseri-teker")] })).body.blocker).toMatch(/tahsilata/);
    expect((await call("GET", "/admin/vade", "buyer")).status).toBe(403);
    expect((await call("POST", `/vade/planlar/${plan.id}/odeme`, "s1")).status).toBe(403);
    const prod = await buildApp({ db: handle.db, integrations, jwtSecret: "t", llm: null, clock, enableDevRoutes: false });
    const res = await prod.inject({ method: "POST", url: `/admin/vade/${plan.id}/ileri-sar`, payload: { days: 1 }, headers: { authorization: `Bearer ${tok.ops}` } });
    expect(res.statusCode).toBe(404);
    await prod.close();
  }, 120_000);
});
