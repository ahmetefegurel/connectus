import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { createDb, type DbHandle } from "./db/client";
import { mockIntegrations } from "./integrations";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seed } from "./seed-data";
import { seedDemoOrders } from "./seed-orders";

let handle: DbHandle;
let app: FastifyInstance;
let rc: any;
const tok: Record<string, string> = {};
async function call(method: "GET" | "POST", url: string, who?: string, payload?: unknown) {
  const res = await app.inject({ method, url, payload: payload as object | undefined, headers: who ? { authorization: `Bearer ${tok[who]}` } : {} });
  return { status: res.statusCode, body: res.json() as any };
}

describe("risk merkezi", () => {
  beforeAll(async () => {
    handle = await createDb();
    await seed(handle.db);
    await seedDemoOrders(handle.db);
    app = await buildApp({ db: handle.db, integrations: mockIntegrations(), jwtSecret: "t", llm: null });
    for (const [k, email] of [
      ["ops", DEMO_ACCOUNTS.admin],
      ["buyer", DEMO_ACCOUNTS.buyer],
      ["s1", DEMO_ACCOUNTS.seller1],
    ] as const)
      tok[k] = (await call("POST", "/auth/login", undefined, { email, password: DEMO_PASSWORD })).body.token;
    // İlk çağrı risk modelini eğitir ve doğrulamayı hesaplar (önbelleğe alınır)
    const t = Date.now();
    const r = await call("GET", "/admin/risk-merkezi", "ops");
    expect(r.status).toBe(200);
    rc = r.body;
    console.log("risk merkezi ilk yükleme", Date.now() - t, "ms");
  }, 120_000);
  afterAll(async () => {
    await app.close();
    await handle.close();
  });

  it("yalnızca operasyon ekibi görür; ikinci çağrı önbellekten hızlı", async () => {
    const t = Date.now();
    expect((await call("GET", "/admin/risk-merkezi", "ops")).status).toBe(200);
    expect(Date.now() - t).toBeLessThan(3000);
    expect((await call("GET", "/admin/risk-merkezi", "buyer")).status).toBe(403);
    expect((await call("GET", "/admin/risk-merkezi", "s1")).status).toBe(403);
  });

  it("açık siparişleri risk modeliyle puanlar, itirazlı sipariş en üstte", async () => {
    const { summary, orders } = rc;
    // Demo: itirazlı, teslim edilmiş, kargoda ve emanette birer sipariş açık
    expect(summary.openOrders).toBe(4);
    expect(orders.map((o: any) => o.status).sort()).toEqual(["DELIVERED", "DISPUTED", "PAID_HELD", "SHIPPED"]);
    expect(orders[0].status).toBe("DISPUTED");
    expect(orders[0].dispute).not.toBeNull();
    expect(summary.openDisputes).toBe(1);
    for (const o of orders) {
      expect(o.risk.probability).toBeGreaterThan(0);
      expect(o.risk.probability).toBeLessThan(1);
      expect(["dusuk", "orta", "yuksek"]).toContain(o.risk.level);
      expect(o.mainItem.length).toBeGreaterThan(0);
    }
    expect(summary.byLevel.dusuk + summary.byLevel.orta + summary.byLevel.yuksek).toBe(4);
  });

  it("dikkat isteyen satıcıları nedenleriyle listeler: kopya CE belgesi Ümraniye Kilit'te", async () => {
    const body = rc;
    const kilit = body.sellers.find((s: any) => s.signals.some((x: any) => x.key === "belge" && x.severity === "yuksek"));
    expect(kilit.name).toMatch(/Kilit/);
    expect(body.summary.highFraudDocs).toBeGreaterThanOrEqual(1);
    for (const s of body.sellers) expect(s.signals.length).toBeGreaterThan(0);
  });

  it("alıcının vade limiti vade kurallarıyla aynı, itiraz limiti düşürür", async () => {
    const body = rc;
    const proje = body.buyers.find((b: any) => b.history.completedOrders > 0);
    expect(proje.eligible).toBe(true);
    expect(proje.limit).toBeGreaterThan(0);
    expect(proje.reasons.some((t: string) => /itiraz/.test(t))).toBe(true);
    expect(body.model.testOrders).toBeGreaterThan(0);
    expect(typeof body.model.healthy).toBe("boolean");
  });
});
