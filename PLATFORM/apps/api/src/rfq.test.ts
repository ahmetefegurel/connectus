import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { createDb, type DbHandle } from "./db/client";
import { mockIntegrations } from "./integrations";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seed } from "./seed-data";

let handle: DbHandle;
let app: FastifyInstance;
const tokens: Record<string, string> = {};

async function call(method: "GET" | "POST", url: string, who?: string, payload?: unknown) {
  const res = await app.inject({
    method,
    url,
    payload: payload as object | undefined,
    headers: who ? { authorization: `Bearer ${tokens[who]}` } : {},
  });
  return { status: res.statusCode, body: res.json() as any };
}

async function login(key: string, email: string) {
  const r = await call("POST", "/auth/login", undefined, { email, password: DEMO_PASSWORD });
  expect(r.status).toBe(200);
  tokens[key] = r.body.token;
}

beforeAll(async () => {
  handle = await createDb();
  await seed(handle.db);
  app = await buildApp({ db: handle.db, integrations: mockIntegrations(), jwtSecret: "test" });
  await login("buyer", DEMO_ACCOUNTS.buyer);
  await login("s1", DEMO_ACCOUNTS.seller1);
  await login("s2", DEMO_ACCOUNTS.seller2);
}, 60_000);

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("teklif talebi (RFQ)", () => {
  let rfqId = "";
  let q1 = "";
  let q2 = "";
  let s1ProductId = "";

  it("doğrulama: kısa başlık ve satıcı rolü reddedilir", async () => {
    const bad = await call("POST", "/rfqs", "buyer", { title: "abc", quantity: 10, unit: "adet" });
    expect(bad.status).toBe(400);
    const asSeller = await call("POST", "/rfqs", "s1", { title: "Ahşap sandalye", quantity: 10, unit: "adet" });
    expect(asSeller.status).toBe(403);
  });

  it("alıcı talep oluşturur", async () => {
    const cats = (await call("GET", "/categories")).body as any[];
    const r = await call("POST", "/rfqs", "buyer", {
      title: "Döşemeli ahşap sandalye, 3 renk",
      description: "Ceviz tonu, kumaş döşeme",
      categoryId: cats[0].id,
      quantity: 600,
      unit: "adet",
      targetUnitPrice: 12000,
      deliveryCity: "İzmir",
      neededBy: "2027-01-15",
    });
    expect(r.status).toBe(201);
    expect(r.body.status).toBe("OPEN");
    rfqId = r.body.id;

    const mine = await call("GET", "/rfqs/mine", "buyer");
    const row = mine.body.find((x: any) => x.id === rfqId);
    expect(row.quoteCount).toBe(0);
    expect(row.bestUnitPrice).toBeNull();
  });

  it("satıcı açık talepleri maskeli alıcıyla görür", async () => {
    const list = await call("GET", "/seller/rfqs", "s1");
    expect(list.status).toBe(200);
    const row = list.body.find((x: any) => x.id === rfqId);
    expect(row).toBeTruthy();
    expect(row.myQuote).toBeNull();
    expect(row.buyer.masked).toMatch(/\*\*\*/);
    expect(row.buyerOrgId).toBeUndefined();
    expect((await call("GET", "/seller/rfqs", "buyer")).status).toBe(403);
  });

  it("satıcı teklif verir; başkasının ürünü reddedilir; ikinci teklif 409", async () => {
    const s1Products = (await call("GET", "/seller/products", "s1")).body as any[];
    const s2Products = (await call("GET", "/seller/products", "s2")).body as any[];
    s1ProductId = s1Products[0].id;

    const foreign = await call("POST", `/rfqs/${rfqId}/quotes`, "s1", {
      unitPrice: 11000,
      leadTimeDays: 10,
      productId: s2Products[0].id,
    });
    expect(foreign.status).toBe(400);

    const ok = await call("POST", `/rfqs/${rfqId}/quotes`, "s1", {
      unitPrice: 11000,
      leadTimeDays: 10,
      note: "Numune 3 günde",
      productId: s1ProductId,
    });
    expect(ok.status).toBe(201);
    q1 = ok.body.id;

    const dup = await call("POST", `/rfqs/${rfqId}/quotes`, "s1", { unitPrice: 10500, leadTimeDays: 7 });
    expect(dup.status).toBe(409);

    const badLead = await call("POST", `/rfqs/${rfqId}/quotes`, "s2", { unitPrice: 10500, leadTimeDays: 120 });
    expect(badLead.status).toBe(400);

    const s2 = await call("POST", `/rfqs/${rfqId}/quotes`, "s2", { unitPrice: 9800, leadTimeDays: 20 });
    expect(s2.status).toBe(201);
    q2 = s2.body.id;

    const list = await call("GET", "/seller/rfqs", "s1");
    const row = list.body.find((x: any) => x.id === rfqId);
    expect(row.myQuote.id).toBe(q1);
    expect(row.quoteCount).toBe(2);
  });

  it("satıcı detayda yalnızca kendi teklifini görür; alıcı hepsini", async () => {
    const asSeller = await call("GET", `/rfqs/${rfqId}`, "s1");
    expect(asSeller.status).toBe(200);
    expect(asSeller.body.quotes).toBeUndefined();
    expect(asSeller.body.myQuote.id).toBe(q1);
    expect(asSeller.body.quoteCount).toBe(2);

    const asBuyer = await call("GET", `/rfqs/${rfqId}`, "buyer");
    expect(asBuyer.body.quotes).toHaveLength(2);
    const s1q = asBuyer.body.quotes.find((q: any) => q.id === q1);
    expect(s1q.seller.legalName).toBeTruthy();
    expect(typeof s1q.seller.completedOrderCount).toBe("number");
    expect(s1q.product.id).toBe(s1ProductId);

    const mine = await call("GET", "/rfqs/mine", "buyer");
    const row = mine.body.find((x: any) => x.id === rfqId);
    expect(row.quoteCount).toBe(2);
    expect(row.bestUnitPrice).toBe(9800);
  });

  it("alıcı teklifi kabul eder → diğerleri reddedilir, talep AWARDED", async () => {
    expect((await call("POST", `/rfqs/${rfqId}/quotes/${q1}/accept`, "s1")).status).toBe(403);
    const acc = await call("POST", `/rfqs/${rfqId}/quotes/${q1}/accept`, "buyer");
    expect(acc.status).toBe(200);
    expect(acc.body.productId).toBe(s1ProductId);
    expect(acc.body.sellerOrgId).toBeTruthy();

    const detail = await call("GET", `/rfqs/${rfqId}`, "buyer");
    expect(detail.body.status).toBe("AWARDED");
    expect(detail.body.quotes.find((q: any) => q.id === q1).status).toBe("ACCEPTED");
    expect(detail.body.quotes.find((q: any) => q.id === q2).status).toBe("REJECTED");

    // Tekrar kabul / kapatma / yeni teklif engellenir
    expect((await call("POST", `/rfqs/${rfqId}/quotes/${q2}/accept`, "buyer")).status).toBe(409);
    expect((await call("POST", `/rfqs/${rfqId}/close`, "buyer")).status).toBe(409);
    const list = await call("GET", "/seller/rfqs", "s1");
    expect(list.body.find((x: any) => x.id === rfqId)).toBeUndefined();

    // Kabul edilen teklifle satıcıya mesaj başlatılabilir
    const conv = await call("POST", "/conversations", "buyer", { sellerOrgId: acc.body.sellerOrgId, productId: acc.body.productId });
    expect([200, 201]).toContain(conv.status);
  });

  it("alıcı açık talebi kapatır; kapalı talebe teklif verilemez", async () => {
    const r = await call("POST", "/rfqs", "buyer", { title: "Sunta vidası 4x40 kutu", quantity: 2000, unit: "adet" });
    expect(r.status).toBe(201);
    const closed = await call("POST", `/rfqs/${r.body.id}/close`, "buyer");
    expect(closed.status).toBe(200);
    expect(closed.body.status).toBe("CLOSED");
    const q = await call("POST", `/rfqs/${r.body.id}/quotes`, "s1", { unitPrice: 500, leadTimeDays: 3 });
    expect(q.status).toBe(409);
  });
});
