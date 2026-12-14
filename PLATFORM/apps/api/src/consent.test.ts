import { isValidVkn } from "@tedarikhub/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { createDb, type DbHandle } from "./db/client";
import { mockIntegrations } from "./integrations";
import { OpenAiCompatibleLlm } from "./modules/ai/llm";
import { consents, users } from "./db/schema";
import { hasConsent } from "./modules/consent/service";
import { seed } from "./seed-data";
import { eq } from "drizzle-orm";

/** Geçerli, tohumda olmayan bir VKN üret */
function vkn(prefix: string) {
  for (let d = 0; d <= 9; d++) if (isValidVkn(`${prefix}${d}`)) return `${prefix}${d}`;
  throw new Error("VKN üretilemedi");
}

describe("KVKK onayları", () => {
  let handle: DbHandle;
  let app: FastifyInstance;
  let token = "";
  const call = async (method: string, url: string, payload?: unknown) => {
    const r = await app.inject({ method: method as "GET", url, payload: payload as object | undefined, headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { status: r.statusCode, body: r.json() as any };
  };
  const base = {
    orgType: "BUYER",
    legalName: "Rıza Test Proje Ltd.",
    taxOffice: "Kadıköy",
    city: "İstanbul",
    email: "riza@test.test",
    password: "Sifre12345",
    fullName: "Deniz Yılmaz",
    kvkkConsent: true,
  };

  beforeAll(async () => {
    handle = await createDb();
    await seed(handle.db);
    // Gerçek model adaptörü, ulaşılamayan adres: rıza kontrolü ağ çağrısından ÖNCE yapılmalı
    const llm = new OpenAiCompatibleLlm({ providerName: "Test", baseUrl: "http://127.0.0.1:9", apiKey: "x", model: "m", timeoutMs: 500 });
    app = await buildApp({ db: handle.db, integrations: mockIntegrations(), jwtSecret: "t", llm });
  }, 120_000);
  afterAll(async () => {
    await app.close();
    await handle.close();
  });

  it("kayıtta üyelik koşulları zorunlu, açık rızalar isteğe bağlı", async () => {
    const taxId = vkn("123456789");
    expect((await call("POST", "/auth/register", { ...base, taxId })).status).toBe(400);
    const r = await call("POST", "/auth/register", { ...base, taxId, termsAccepted: true, consents: { ticari_ileti: true } });
    expect(r.status).toBe(201);
    token = r.body.token;
    const c = await call("GET", "/account/consents");
    const state = Object.fromEntries(c.body.items.map((i: any) => [i.kind, i.granted]));
    expect(state).toEqual({ aydinlatma: true, uyelik: true, ai_yurtdisi: false, sohbet_analizi: false, operator_kredi: false, ticari_ileti: true });
    expect(c.body.history.every((h: any) => h.channel === "kayit")).toBe(true);
  });

  it("zorunlu onay geri alınamaz, isteğe bağlı rıza verilip geri alınır ve geçmişte kalır", async () => {
    expect((await call("PUT", "/account/consents", { kind: "uyelik", granted: false })).status).toBe(400);
    expect((await call("PUT", "/account/consents", { kind: "ticari_ileti", granted: false })).status).toBe(200);
    const c = await call("GET", "/account/consents");
    expect(c.body.items.find((i: any) => i.kind === "ticari_ileti").granted).toBe(false);
    expect(c.body.history.filter((h: any) => h.kind === "ticari_ileti").map((h: any) => h.granted)).toEqual([false, true]);
  });

  it("yapay zekâ rızası yoksa modele hiç gidilmez; verilince çağrı modele ulaşır", async () => {
    const before = await call("POST", "/ai/agent", { messages: [{ role: "user", content: "40 sandalye lazım" }] });
    expect(before.status).toBe(403);
    expect(before.body.code).toBe("AI_CONSENT_REQUIRED");
    expect((await call("PUT", "/account/consents", { kind: "ai_yurtdisi", granted: true, channel: "ai_istemi" })).status).toBe(200);
    const after = await call("POST", "/ai/agent", { messages: [{ role: "user", content: "40 sandalye lazım" }] });
    // Test adresi ulaşılamaz: artık rıza hatası değil, bağlantı hatası
    expect(after.status).not.toBe(403);
  });

  it("rıza yokken kurallı yedeği olan özellik yapay zekâsız çalışır", async () => {
    await call("PUT", "/account/consents", { kind: "ai_yurtdisi", granted: false });
    const r = await call("POST", "/karne/eslestir", { text: "10 bin adet mobilya tekeri, başım ağrımasın" });
    expect(r.status).toBe(200);
    expect(r.body.intent.family).toBe("teker");
    expect(r.body.results.length).toBeGreaterThan(0);
  });

  it("onaylardan önce tohumlanmış demo veritabanında eksik demo onaylarını tamamlar, geri alınanı ellemez", async () => {
    const buyer = (await handle.db.select().from(users).where(eq(users.email, "proje@tedarikhub.test")))[0]!;
    const seller = (await handle.db.select().from(users).where(eq(users.email, "demir-ahsap@tedarikhub.test")))[0]!;
    // Eski veritabanı: demo alıcının hiç onay kaydı yok; satıcı yapay zekâ onayını bilerek geri almış
    await handle.db.delete(consents).where(eq(consents.userId, buyer.id));
    await handle.db.insert(consents).values({ userId: seller.id, orgId: seller.orgId, kind: "ai_yurtdisi", granted: false, version: "test", channel: "web", createdAt: new Date(Date.now() + 1000) });
    expect(await hasConsent(handle.db, buyer.id, "ai_yurtdisi")).toBe(false);

    await seed(handle.db); // API açılışında çalışan yol (veritabanı zaten dolu)

    expect(await hasConsent(handle.db, buyer.id, "ai_yurtdisi")).toBe(true);
    expect(await hasConsent(handle.db, buyer.id, "sohbet_analizi")).toBe(true);
    expect(await hasConsent(handle.db, seller.id, "ai_yurtdisi")).toBe(false);
  });
});

