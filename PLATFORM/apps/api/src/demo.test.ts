import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { createDb, type DbHandle } from "./db/client";
import { users, vadePlans } from "./db/schema";
import { mockIntegrations } from "./integrations";
import { DEMO_LATE_BUYER } from "./modules/demo/prepare";
import { demoOperatorLines } from "./modules/operator/demo-lines";
import { DEMO_ACCOUNTS, seed } from "./seed-data";

describe("jüri demosu", () => {
  let handle: DbHandle;
  let app: FastifyInstance;
  const as = async (account: string) => (await app.inject({ method: "POST", url: "/dev/demo/giris", payload: { account } })).json().token as string;
  const get = async (url: string, token?: string) => {
    const r = await app.inject({ method: "GET", url, headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { status: r.statusCode, body: r.json() as any };
  };

  beforeAll(async () => {
    handle = await createDb();
    await seed(handle.db);
    app = await buildApp({ db: handle.db, integrations: mockIntegrations(demoOperatorLines()), jwtSecret: "t", llm: null, enableDevRoutes: true });
  }, 120_000);
  afterAll(async () => {
    await app.close();
    await handle.close();
  });

  it("hazırlanmadan önce durum boş; sepet ve hesaplar hazır", async () => {
    const r = await get("/dev/demo");
    expect(r.body.prepared).toBe(false);
    expect(r.body.cart).toHaveLength(2);
    expect(r.body.accounts.find((a: any) => a.key === "gecikmis").exists).toBe(false);
  });

  it("hazırlık vadeli alım geçmişini gerçek akışla kurar ve bir kez çalışır", async () => {
    const r = await app.inject({ method: "POST", url: "/dev/demo/hazirla" });
    expect(r.json()).toEqual({ alreadyPrepared: false, plans: 3 });
    const again = await app.inject({ method: "POST", url: "/dev/demo/hazirla" });
    expect(again.json().alreadyPrepared).toBe(true);

    const buyer = await get("/vade/planlar", await as("alici"));
    const byStatus = Object.fromEntries(buyer.body.plans.map((p: any) => [p.status, p]));
    expect(byStatus.PAID.onTime).toBe(true);
    expect(byStatus.PAID.feePaid).toBeLessThan(byStatus.PAID.fee);
    expect(byStatus.ACTIVE.daysToDue).toBe(5);
    expect(byStatus.ACTIVE.reminders.map((x: any) => x.kind)).toEqual(["vade_7_gun_once"]);
    expect(byStatus.PAID.orders[0].status).toBe("COMPLETED");

    const late = await get("/vade/planlar", await as("gecikmis"));
    const p = late.body.plans[0];
    expect(p.status).toBe("OVERDUE");
    expect(p.payoff.daysLate).toBe(11);
    expect(p.reminders.map((x: any) => x.kind)).toEqual(["gecikme_7_gun", "gecikme_1_gun", "vade_gunu", "vade_1_gun_once", "vade_7_gun_once"]);
    // Tarihler geçmişe yayılmış: plan kaydı ödeme anında
    const [row] = await handle.db.select().from(vadePlans).where(eq(vadePlans.id, p.id));
    expect(Math.abs(+row!.createdAt - +row!.startAt!)).toBeLessThan(1000);
    const status = (await get("/dev/demo")).body;
    expect(status.prepared).toBe(true);
    // Örnek sohbet: satıcının telefon numarası alıcıya gizli gider
    const msgs = await get(`/conversations/${status.conversationId}/messages`, await as("alici"));
    expect(msgs.status).toBe(200);
    expect(JSON.stringify(msgs.body)).toContain("[gizlendi]");
    expect(JSON.stringify(msgs.body)).not.toContain("0532 412 35 80");
  }, 180_000);

  it("demo hesabına geçiş yalnızca listedeki hesaplar için", async () => {
    const me = await get("/me", await as("aksesuar"));
    expect(me.body.user.email).toBe(DEMO_ACCOUNTS.seller2);
    expect((await app.inject({ method: "POST", url: "/dev/demo/giris", payload: { account: "herkes" } })).statusCode).toBe(400);
    const u = await handle.db.query.users.findFirst({ where: eq(users.email, DEMO_LATE_BUYER.email) });
    expect(u).toBeTruthy();
  });

  it("etki ölçümü kayıtlardan sayar ve yalnızca operasyona açık", async () => {
    expect((await get("/admin/etki", await as("alici"))).status).toBe(403);
    // Kaya Aksesuar'ın hattında SIM yeni değişti: IBAN değişikliği durdurulur ve etkide sayılır
    const t = await as("aksesuar");
    const res = await app.inject({ method: "PATCH", url: "/orgs/me", payload: { iban: "TR320010009999901234567890" }, headers: { authorization: `Bearer ${t}` } });
    expect(res.statusCode).toBe(409);
    const r = await get("/admin/etki", await as("operasyon"));
    expect(r.status).toBe(200);
    const e = r.body;
    expect(e.operator.holds).toBe(1);
    expect(e.operator.recentSwap).toBeGreaterThanOrEqual(1);
    expect(e.operator.holderMismatch).toBeGreaterThanOrEqual(1);
    expect(e.docs.high).toBeGreaterThanOrEqual(1);
    expect(e.vade).toMatchObject({ paid: 1, overdue: 1, onTimeRate: 1 });
    expect(e.vade.financed).toBeGreaterThan(0);
    expect(e.escrow.orders).toBe(3);
    expect(e.risk.auc).toBeGreaterThan(0.5);
    expect(e.risk.top20Capture).toBeGreaterThan(0.2);
    expect(e.leakage.flagged).toBe(1);
    expect(e.pilot.length).toBeGreaterThan(3);
  }, 120_000);

  it("geliştirme uçları kapalıyken demo uçları yok, etki ölçümü var", async () => {
    const prod = await buildApp({ db: handle.db, integrations: mockIntegrations(), jwtSecret: "t", llm: null, enableDevRoutes: false });
    expect((await prod.inject({ method: "GET", url: "/dev/demo" })).statusCode).toBe(404);
    expect((await prod.inject({ method: "POST", url: "/dev/demo/giris", payload: { account: "operasyon" } })).statusCode).toBe(404);
    expect((await prod.inject({ method: "GET", url: "/admin/etki" })).statusCode).toBe(401);
    await prod.close();
  });
});
