import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { planFor } from "@tedarikhub/shared";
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
  // Demo modu (mock PSP): ücretli paket ücreti tahsil edilmiş sayılır
  app = await buildApp({ db: handle.db, integrations: mockIntegrations(), jwtSecret: "test", enableDevRoutes: true });
  await login("buyer", DEMO_ACCOUNTS.buyer);
  await login("s1", DEMO_ACCOUNTS.seller1);
  await login("s2", DEMO_ACCOUNTS.seller2);
}, 60_000);

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("satıcı üyelik paketleri", () => {
  it("paketler herkese açık; satıcı kendi paketini ve kullanımını görür", async () => {
    const plans = await call("GET", "/membership/plans");
    expect(plans.body.map((p: any) => p.tier)).toEqual(["BASLANGIC", "GUMUS", "ALTIN"]);
    const me = await call("GET", "/membership/me", "s1");
    expect(me.body.tier).toBe("GUMUS");
    expect(me.body.feeRateBps).toBe(260);
    expect(me.body.usage.activeProducts).toBeGreaterThan(0);
    expect((await call("GET", "/membership/me", "buyer")).status).toBe(403);
  });

  it("yükseltme komisyonu düşürür, rozet ürün listesinde görünür", async () => {
    const r = await call("POST", "/membership/subscribe", "s1", { tier: "ALTIN", period: "YEARLY" });
    expect(r.status).toBe(200);
    expect(r.body.charged).toBe(planFor("ALTIN").yearlyMonthlyPrice * 12);
    const me = await call("GET", "/membership/me", "s1");
    expect(me.body.tier).toBe("ALTIN");
    expect(me.body.feeRateBps).toBe(220);
    expect(me.body.usage.maxActiveProducts).toBeNull();
    const list = await call("GET", "/products?pageSize=60");
    const mine = await call("GET", `/products?q=${encodeURIComponent("Demir Ahşap")}&pageSize=60`);
    expect(mine.body.items.find((i: any) => i.seller.legalName.startsWith("Demir")).seller.membershipTier).toBe("ALTIN");
    // Aramasız vitrinde Altın paket satıcılar önce
    expect(list.body.items[0].seller.membershipTier).toBe("ALTIN");
  });

  it("Başlangıç paketinde aylık teklif limiti uygulanır", async () => {
    const usage = (await call("GET", "/membership/me", "s2")).body.usage;
    expect(usage.monthlyQuotes).toBe(5);
    const left = usage.monthlyQuotes - usage.quotesThisMonth; // seed'de verilmiş teklifler de sayılır
    const ids: string[] = [];
    for (let i = 0; i <= left; i++) {
      const r = await call("POST", "/rfqs", "buyer", { title: `Test talebi ${i + 1} ahşap sandalye`, quantity: 100, unit: "adet" });
      ids.push(r.body.id);
    }
    for (let i = 0; i < left; i++) {
      const q = await call("POST", `/rfqs/${ids[i]}/quotes`, "s2", { unitPrice: 10_000, leadTimeDays: 5 });
      expect(q.status).toBe(201);
    }
    const over = await call("POST", `/rfqs/${ids[left]}/quotes`, "s2", { unitPrice: 10_000, leadTimeDays: 5 });
    expect(over.status).toBe(403);
    expect(over.body.code).toBe("PLAN_LIMIT");
  });
});
