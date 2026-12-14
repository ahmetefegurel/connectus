import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { createDb, type DbHandle } from "./db/client";
import { mockIntegrations } from "./integrations";
import { ibanValid } from "./modules/admin/ops";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seed } from "./seed-data";
import { seedDemoOrders } from "./seed-orders";

let handle: DbHandle;
let app: FastifyInstance;
const tok: Record<string, string> = {};
async function call(method: "GET" | "POST", url: string, who?: string, payload?: unknown) {
  const res = await app.inject({ method, url, payload: payload as object | undefined, headers: who ? { authorization: `Bearer ${tok[who]}` } : {} });
  return { status: res.statusCode, body: res.json() as any };
}

describe("operasyon paneli", () => {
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
  }, 60_000);
  afterAll(async () => {
    await app.close();
    await handle.close();
  });

  it("panel uçları yalnızca operasyon ekibine açık", async () => {
    for (const url of ["/admin/ozet", "/admin/islemler", "/admin/sellers", "/admin/orders", "/admin/disputes", "/admin/leakage", "/admin/doc-fraud"]) {
      expect((await call("GET", url, "ops")).status, url).toBe(200);
      expect((await call("GET", url, "buyer")).status, url).toBe(403);
      expect((await call("GET", url, "s1")).status, url).toBe(403);
    }
  });

  it("menü rozetleri bekleyen işleri doğru sayar", async () => {
    const s = (await call("GET", "/admin/ozet", "ops")).body;
    const pending = (await call("GET", "/admin/sellers?status=PENDING", "ops")).body;
    expect(s.pendingSellers).toBe(pending.length);
    expect(s.pendingSellers).toBeGreaterThan(0);
    expect(s.openDisputes).toBe(1);
    expect(s.openOrders).toBe(4);
    expect(s.highFraudDocs).toBeGreaterThanOrEqual(1);
  });

  it("IBAN doğrulaması mod-97 ile yapılır", () => {
    expect(ibanValid("TR33 0006 1005 1978 6457 8413 26")).toBe(true);
    expect(ibanValid("TR33 0006 1005 1978 6457 8413 27")).toBe(false);
    expect(ibanValid("TR12")).toBe(false);
    expect(ibanValid(null)).toBe(false);
  });

  it("satıcı dosyası kontrol listesini, belgeleri ve önerilen yöntemi verir", async () => {
    const all = (await call("GET", "/admin/sellers", "ops")).body;
    const ayse = all.find((x: any) => x.verificationStatus === "PENDING");
    const d = (await call("GET", `/admin/sellers/${ayse.id}/dosya`, "ops")).body;
    expect(d.org.id).toBe(ayse.id);
    expect(d.checks.map((c: any) => c.key)).toEqual(expect.arrayContaining(["vergi", "iban", "adres", "belge", "sahtecilik", "katalog", "kisi"]));
    expect(d.suggestedMethod).toBe(d.org.city === "İstanbul" ? "FIELD_VISIT" : "VIDEO_CALL");
    expect(d.canApprove).toBe(d.blockers.length === 0);
    expect((await call("GET", "/admin/sellers/00000000-0000-4000-8000-000000000000/dosya", "ops")).status).toBe(404);
  });

  it("yüksek şüpheli belgesi olan satıcı onaylanamaz", async () => {
    const all = (await call("GET", "/admin/sellers", "ops")).body;
    const kilit = all.find((x: any) => x.fraudHigh > 0);
    expect(kilit).toBeTruthy();
    const d = (await call("GET", `/admin/sellers/${kilit.id}/dosya`, "ops")).body;
    expect(d.canApprove).toBe(false);
    expect(d.checks.find((c: any) => c.key === "sahtecilik").status).toBe("kaldi");
    const r = await call("POST", `/admin/sellers/${kilit.id}/verify`, "ops", { approve: true, method: "FIELD_VISIT" });
    expect(r.status).toBe(400);
    expect(r.body.code ?? r.body.error).toBe("FRAUD_DOC");
  });

  it("ihtilaf kaydı alıcı, satıcı, ürün ve kargo bilgisini taşır", async () => {
    const [d] = (await call("GET", "/admin/disputes", "ops")).body;
    expect(d.order.status).toBe("DISPUTED");
    expect(d.buyer).not.toBe("");
    expect(d.seller).not.toBe("");
    expect(d.items.length).toBeGreaterThan(0);
  });

  it("kaçak mesajları konuşma başına gruplanır", async () => {
    const rows = (await call("GET", "/admin/leakage", "ops")).body;
    for (const c of rows) {
      expect(c.count).toBe(c.messages.length);
      expect(c.messages.every((m: any) => m.findings.length > 0)).toBe(true);
      expect(new Set(rows.map((x: any) => x.conversationId)).size).toBe(rows.length);
    }
  });

  it("sipariş listesi durum sayılarını ve süzmeyi destekler", async () => {
    const all = (await call("GET", "/admin/orders", "ops")).body;
    expect(all.orders.length).toBe(Object.values(all.counts).reduce((a: number, b: any) => a + b, 0));
    const shipped = (await call("GET", "/admin/orders?status=SHIPPED", "ops")).body;
    expect(shipped.orders.length).toBe(all.counts.SHIPPED ?? 0);
    expect(shipped.orders.every((o: any) => o.status === "SHIPPED")).toBe(true);
  });

  it("satıcı reddi denetim kaydına düşer ve son işlemlerde görünür", async () => {
    const [p] = (await call("GET", "/admin/sellers?status=PENDING", "ops")).body;
    expect((await call("POST", `/admin/sellers/${p.id}/verify`, "ops", { approve: false, reason: "Vergi levhası okunmuyor" })).status).toBe(200);
    const log = (await call("GET", "/admin/islemler", "ops")).body;
    expect(log[0].action).toBe("REJECT_SELLER");
    expect(log[0].subject).toBe(p.legalName);
  });
});
