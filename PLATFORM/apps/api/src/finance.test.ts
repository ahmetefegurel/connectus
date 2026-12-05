import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { createDb, type DbHandle } from "./db/client";
import { mockIntegrations } from "./integrations";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seed } from "./seed-data";

let handle: DbHandle;
let app: FastifyInstance;
let now = new Date("2026-12-01T09:00:00Z");
const clock = { now: () => now };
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

const address = { fullName: "Kerem Yıldırım", phone: "05321234567", city: "Ankara", district: "Çankaya", line: "Kızılay Atatürk Bulvarı No:112" };

beforeAll(async () => {
  handle = await createDb();
  await seed(handle.db);
  app = await buildApp({ db: handle.db, integrations: mockIntegrations(), jwtSecret: "test", clock, enableDevRoutes: true });
  await login("buyer", DEMO_ACCOUNTS.buyer);
  await login("s1", DEMO_ACCOUNTS.seller1);
}, 60_000);

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("finans panelleri: özetler hakediş kaydıyla tutarlı", () => {
  let orderId: string;
  let checkoutTotal: number;

  it("yetki: alıcı satıcı finansını, satıcı alıcı finansını göremez", async () => {
    expect((await call("GET", "/finance/seller/summary", "buyer")).status).toBe(403);
    expect((await call("GET", "/finance/buyer/summary", "s1")).status).toBe(403);
    expect((await call("GET", "/dashboard/seller/stats")).status).toBe(401);
  });

  it("ödeme → teslim: tutar güvencede ve tahmini aktarım listesinde", async () => {
    const before = (await call("GET", "/finance/seller/summary", "s1")).body;
    const list = (await call("GET", `/products?q=${encodeURIComponent("Gürgen Sandalye")}`)).body.items;
    const mine = list.find((i: any) => i.seller.legalName.startsWith("Demir"));
    const product = (await call("GET", `/products/${mine.id}`)).body;
    const variant = product.variants.find((v: any) => v.stockPacks >= 10);
    const r = await call("POST", "/checkout", "buyer", {
      items: [{ variantId: variant.id, packs: product.moqPacks > 10 ? product.moqPacks : 10 }],
      method: "CARD_INSTALLMENT",
      installments: 3,
      shippingAddress: address,
    });
    expect(r.status).toBe(201);
    orderId = r.body.orderIds[0];
    expect((await call("POST", `/dev/psp/complete/${r.body.checkoutId}`)).status).toBe(200);

    const stats = (await call("GET", "/dashboard/seller/stats", "s1")).body;
    expect(stats.actions.invoiceNeeded).toBeGreaterThanOrEqual(1);
    expect(stats.actions.orders.shipNeeded.some((o: any) => o.orderId === orderId)).toBe(true);
    expect(stats.last30Days.orders).toBeGreaterThanOrEqual(1);
    expect(stats.topProducts[0].productId).toBe(product.id);

    await call("POST", `/seller/orders/${orderId}/invoice`, "s1", { ettn: "f47ac10b-58cc-4372-a567-0e02b2c3d479" });
    await call("POST", `/seller/orders/${orderId}/ship`, "s1", { carrierCode: "YURTICI", trackingNumber: "123456789012" });
    await call("POST", `/dev/carrier/deliver/${orderId}`);

    const order = (await call("GET", `/orders/${orderId}`, "s1")).body;
    const s = (await call("GET", "/finance/seller/summary", "s1")).body;
    expect(s.pendingInEscrow - before.pendingInEscrow).toBe(order.gross);
    const est = s.nextReleaseEstimates.find((e: any) => e.orderId === orderId);
    expect(est.amount).toBe(order.gross);
    expect(new Date(est.eta).getTime()).toBe(new Date(order.autoAcceptAt).getTime());
    expect(s.iban).toMatch(/^TR33 \*{4}/);
    expect(s.holdPolicy.holdHours).toBe(order.acceptanceHours);

    const b = (await call("GET", "/finance/buyer/summary", "buyer")).body;
    expect(b.inEscrow).toBe(order.gross);
    expect(b.installmentUsage).toBe(1);
    const bt = (await call("GET", "/finance/buyer/transactions", "buyer")).body;
    const pay = bt.items.find((i: any) => i.type === "PAYMENT" && i.orderNos.includes(order.orderNo));
    expect(pay.installments).toBe(3);
    expect(pay.amount).toBe(pay.goodsGross + pay.installmentFee);
    checkoutTotal = pay.amount;
  });

  it("Hızlı Onay → özet ve işlem geçmişi hakediş satırına eşit", async () => {
    expect((await call("POST", `/orders/${orderId}/confirm`, "buyer")).status).toBe(200);
    const order = (await call("GET", `/orders/${orderId}`, "s1")).body;
    expect(order.settlements).toHaveLength(1);
    const st = order.settlements[0];

    const s = (await call("GET", "/finance/seller/summary", "s1")).body;
    expect(s.releasedToDate).toBe(st.payout);
    expect(s.feesBreakdown).toEqual({
      platformFee: st.platformFee,
      platformFeeVat: st.platformFeeVat,
      paymentFee: st.paymentFee,
      stopaj: st.stopaj,
    });
    expect(s.pendingInEscrow).toBe(0);
    expect(s.nextReleaseEstimates).toHaveLength(0);
    expect(s.thisMonthGross).toBe(order.gross);

    const tx = (await call("GET", "/finance/seller/transactions?page=1&pageSize=10", "s1")).body;
    expect(tx.total).toBe(1);
    expect(tx.items[0]).toMatchObject({ type: "SETTLEMENT", orderNo: order.orderNo, payout: st.payout, stopaj: st.stopaj });

    const b = (await call("GET", "/finance/buyer/summary", "buyer")).body;
    expect(b.inEscrow).toBe(0);
    expect(b.totalPaid).toBe(checkoutTotal);
    expect(b.totalSpent).toBe(checkoutTotal);
    expect(b.ordersByStatus.COMPLETED).toBe(1);

    const p = (await call("GET", "/account/profile", "buyer")).body;
    expect(p.org.taxIdMasked).toContain("*");
    expect(JSON.stringify(p)).not.toMatch(/TR33\d{4}/);
  });
});
