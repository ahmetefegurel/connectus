import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, expect, it } from "vitest";
import { buildApp } from "./app";
import { createDb, type DbHandle } from "./db/client";
import { mockIntegrations } from "./integrations";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seed } from "./seed-data";
import { seedDemoOrders } from "./seed-orders";

let handle: DbHandle;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
async function call(method: "GET" | "POST" | "PUT", url: string, who?: string, payload?: unknown) {
  const res = await app.inject({ method, url, payload: payload as object | undefined, headers: who ? { authorization: `Bearer ${tokens[who]}` } : {} });
  return { status: res.statusCode, body: res.json() as any };
}

beforeAll(async () => {
  handle = await createDb();
  await seed(handle.db);
  await seedDemoOrders(handle.db);
  app = await buildApp({ db: handle.db, integrations: mockIntegrations(), jwtSecret: "test" });
  for (const [k, email] of [["buyer", DEMO_ACCOUNTS.buyer], ["s1", DEMO_ACCOUNTS.seller1]] as const)
    tokens[k] = (await call("POST", "/auth/login", undefined, { email, password: DEMO_PASSWORD })).body.token;
}, 90_000);
afterAll(async () => {
  await app.close();
  await handle.close();
});

it("gelir tablosu tutarlı: net satış → brüt kâr → FAVÖK → net kâr", async () => {
  const r = await call("GET", "/dashboard/seller/pnl?days=30", "s1");
  expect(r.status).toBe(200);
  const v = Object.fromEntries(r.body.lines.map((l: any) => [l.key, l.amount]));
  expect(r.body.orders).toBeGreaterThan(0);
  expect(v.netSales).toBeGreaterThan(0);
  expect(v.grossProfit).toBe(v.netSales + v.cogs);
  expect(v.ebitda).toBe(v.grossProfit + v.platformFee + v.paymentFee + v.membership + v.logistics + v.fixedOpex);
  expect(v.ebit).toBe(v.ebitda + v.depreciation);
  expect(v.netProfit).toBe(v.preTax + v.tax);
  expect(r.body.vat.payable).toBe(r.body.vat.output - r.body.vat.inputGoods - r.body.vat.inputPlatform);
  expect(r.body.tax.breakEvenAnnual).toBeGreaterThan(0);
  expect((await call("GET", "/dashboard/seller/pnl", "buyer")).status).toBe(403);
});

it("sabit gider ayarı FAVÖK'ü değiştirir; maliyet alıcıya görünmez", async () => {
  const before = (await call("GET", "/dashboard/seller/pnl?days=30", "s1")).body.kpis.ebitda;
  const s = await call("POST", "/seller/finance-settings", "s1", { monthlyOpex: 22_000_00, logisticsBps: 250, monthlyDepreciation: 1_500_00, taxType: "LTD" });
  expect(s.status).toBe(200);
  const after = (await call("GET", "/dashboard/seller/pnl?days=30", "s1")).body;
  expect(after.kpis.ebitda).toBe(before - 10_000_00);
  expect(after.tax.type).toBe("LTD");
  const list = (await call("GET", "/products?pageSize=1")).body.items;
  const detail = (await call("GET", `/products/${list[0].id}`)).body;
  expect(detail.unitCost).toBeUndefined();
});
