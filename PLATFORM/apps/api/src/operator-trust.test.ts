import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { createDb, type DbHandle } from "./db/client";
import { auditLog, organizations, products, productVariants, users } from "./db/schema";
import { mockIntegrations } from "./integrations";
import { CamaraOperatorSignals } from "./integrations/camara";
import { hashPassword } from "./lib/core";
import { DEMO_EXTRA_PHONES, demoOperatorLines } from "./modules/operator/demo-lines";
import { toE164 } from "./modules/operator/signals";
import { trustLevel } from "./modules/operator/trust";
import { buyerLimit, VADE_POLICY } from "./modules/vade/policy";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seed } from "./seed-data";

describe("operatör güven kuralı", () => {
  it("güçlü: doğrulanmış numara + hat sahibi + 3+ yıl faturalı/kurumsal; orta: 1+ yıl; gerisi yok", () => {
    const base = { verified: true, tenure: "3y+" as const, contract: "PAYM" as const, holder: "true" as const };
    expect(trustLevel(base)).toEqual({ level: "guclu", factor: 2 });
    expect(trustLevel({ ...base, contract: "Business" }).level).toBe("guclu");
    expect(trustLevel({ ...base, contract: "PAYG" }).level).toBe("orta"); // ön ödemeli hat güçlü sayılmaz
    expect(trustLevel({ ...base, tenure: "1y+" })).toEqual({ level: "orta", factor: 1.4 });
    expect(trustLevel({ ...base, holder: "not_available" }).level).toBe("orta");
    expect(trustLevel({ ...base, holder: "false" }).level).toBe("yok"); // hat başkasının
    expect(trustLevel({ ...base, verified: false }).level).toBe("yok"); // numara doğrulanmadan hiçbir artış yok
    expect(trustLevel({ ...base, tenure: "1y-" }).level).toBe("yok");
  });

  it("artış yalnızca ince dosyada, yalnızca başlangıç limitine; geçmiş oluşunca yerini siparişlere bırakır", () => {
    const h = { verified: true, completedOrders: 0, completedVolume: 0, disputes: 0, unpaidCheckouts: 0 };
    const op = { level: "guclu" as const, factor: 2, text: "numara doğrulandı" };
    const thin = buyerLimit({ ...h, operator: op });
    expect(thin.limit).toBe(VADE_POLICY.starterLimit * 2);
    expect(thin.reasons.some((r) => r.effect === "artirir" && /Operatör sinyali/.test(r.text))).toBe(true);
    const rich = buyerLimit({ ...h, completedOrders: VADE_POLICY.operatorThinFileOrders, completedVolume: 40_000_00, operator: op });
    expect(rich.limit).toBe(VADE_POLICY.starterLimit + 20_000_00);
    expect(rich.reasons.some((r) => /operatör sinyali yalnızca güvenlik/.test(r.text))).toBe(true);
    // Doğrulanmamış firma ya da gecikmiş borç operatör sinyaliyle açılmaz
    expect(buyerLimit({ ...h, verified: false, operator: op }).blocker).toBeTruthy();
    expect(buyerLimit({ ...h, operator: op, line: { level: "yuksek", text: "Hatta koşulsuz arama yönlendirme açık", cause: "yonlendirme" } }).blocker).toMatch(/kapattığınızda hemen açılır/);
  });
});

describe("CAMARA adaptörü: KYC Tenure, Call Forwarding, Number Verification", () => {
  const fake = (routes: Record<string, { status?: number; json: unknown }>) => {
    const seen: { path: string; body: any }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      seen.push({ path, body: JSON.parse(String(init.body)) });
      const r = routes[path];
      return new Response(JSON.stringify(r?.json ?? {}), { status: r ? (r.status ?? 200) : 404 });
    }) as unknown as typeof fetch;
    return { seen, op: new CamaraOperatorSignals({ baseUrl: "https://gw.test", getToken: async () => "t", fetch: f }) };
  };

  it("cevapları eşler, tarih YYYY-AA-GG gider; hata ya da tanımsız cevapta karar verilmez", async () => {
    const { op, seen } = fake({
      "/kyc-tenure/v0.1/check-tenure": { json: { tenureDateCheck: true, contractType: "Business" } },
      "/call-forwarding-signal/v0.3/unconditional-call-forwardings": { json: { active: true } },
      "/number-verification/v1/verify": { json: { devicePhoneNumberVerified: true } },
    });
    expect(await op.tenure("+905001112233", new Date("2023-12-14T00:00:00Z"))).toEqual({ supported: true, tenureDateCheck: true, contractType: "Business" });
    expect(seen[0]!.body).toEqual({ phoneNumber: "+905001112233", tenureDate: "2023-12-14" });
    expect(await op.callForwarding("+905001112233")).toEqual({ supported: true, active: true });
    expect(await op.numberVerify("+905001112233")).toEqual({ supported: true, verified: true });

    const broken = fake({ "/kyc-tenure/v0.1/check-tenure": { status: 500, json: {} }, "/call-forwarding-signal/v0.3/unconditional-call-forwardings": { json: { foo: 1 } } }).op;
    expect((await broken.tenure("+905001112233", new Date())).supported).toBe(false);
    expect(await broken.callForwarding("+905001112233")).toEqual({ supported: false, active: false });
    expect((await broken.numberVerify("+905001112233")).supported).toBe(false);
  });
});

describe("uçtan uca: kredi geçmişi olmayan alıcı operatör sinyaliyle daha yüksek limit alır", () => {
  let handle: DbHandle;
  let app: FastifyInstance;
  let integrations: ReturnType<typeof mockIntegrations>;
  const tok: Record<string, string> = {};
  const FRESH = "usta-nalbur-test@tedarikhub.test";

  async function call(method: "GET" | "POST" | "PUT" | "PATCH", url: string, who: string, payload?: unknown) {
    const res = await app.inject({ method, url, payload: payload as object | undefined, headers: { authorization: `Bearer ${tok[who]}` } });
    return { status: res.statusCode, body: res.json() as any };
  }
  const cart = async () => {
    const [seller] = await handle.db.select({ id: organizations.id }).from(organizations).where(eq(organizations.pspSubMerchantKey, "sm_demo_mh-kayseri-teker"));
    const [row] = await handle.db
      .select({ variantId: productVariants.id, moq: products.moqPacks })
      .from(productVariants)
      .innerJoin(products, eq(productVariants.productId, products.id))
      .where(and(eq(products.sellerOrgId, seller!.id), eq(products.status, "ACTIVE")))
      .limit(1);
    return [{ variantId: row!.variantId, packs: row!.moq }];
  };
  const offer = async () => (await call("POST", "/vade/teklif", "fresh", { items: await cart() })).body;

  beforeAll(async () => {
    handle = await createDb();
    await seed(handle.db);
    integrations = mockIntegrations(demoOperatorLines());
    app = await buildApp({ db: handle.db, integrations, jwtSecret: "t", llm: null, enableDevRoutes: true });
    // Seed'de siparişi olmayan, doğrulanmış alıcı firma (Usta Nalbur) ve 9 yıllık faturalı hattı olan yetkili
    const [org] = await handle.db.select({ id: organizations.id }).from(organizations).where(and(eq(organizations.legalName, "Usta Nalbur"), eq(organizations.type, "BUYER")));
    await handle.db.insert(users).values({ orgId: org!.id, email: FRESH, passwordHash: await hashPassword(DEMO_PASSWORD), fullName: "Hakan Usta", phone: DEMO_EXTRA_PHONES.fresh, role: "OWNER", kvkkConsentAt: new Date() });
    for (const [k, email] of [
      ["fresh", FRESH],
      ["s1", DEMO_ACCOUNTS.seller1],
    ] as const)
      tok[k] = (await app.inject({ method: "POST", url: "/auth/login", payload: { email, password: DEMO_PASSWORD } })).json().token;
  }, 120_000);
  afterAll(async () => {
    await app?.close();
    await handle?.close();
  });

  it("rıza yokken operatöre hiç sorulmaz, limit standart", async () => {
    integrations.operator.calls.length = 0;
    const o = await offer();
    expect(o.eligible).toBe(true);
    expect(o.limit).toBe(VADE_POLICY.starterLimit);
    expect(o.operator).toMatchObject({ level: "yok", next: "rıza", consent: false });
    // Güvenlik sinyalleri (SIM, yönlendirme) rızadan bağımsız; kredi sinyalleri (süre, sahip, doğrulama) sorulmadı
    expect(integrations.operator.calls.map((c) => c.op).filter((x) => ["tenure", "kycMatch", "numberVerify"].includes(x))).toEqual([]);
    expect((await call("POST", "/vade/operator/dogrula", "fresh")).status).toBe(403);
  }, 60_000);

  it("rıza + numara doğrulaması → güçlü sinyal, başlangıç limiti 2 katı; rıza geri alınınca eski limit", async () => {
    expect((await call("PUT", "/account/consents", "fresh", { kind: "operator_kredi", granted: true })).status).toBe(200);
    const before = (await call("GET", "/vade/operator", "fresh")).body;
    expect(before).toMatchObject({ level: "yok", next: "dogrula", tenure: "3y+", contract: "PAYM", holder: "true" });

    const v = await call("POST", "/vade/operator/dogrula", "fresh");
    expect(v.status).toBe(200);
    expect(v.body).toMatchObject({ ok: true, trust: { level: "guclu", factor: 2, next: null } });
    const [log] = await handle.db.select().from(auditLog).where(eq(auditLog.action, "LINE_NUMBER_VERIFIED"));
    expect(log!.data).toMatchObject({ ok: true });
    expect(String(log!.data.masked)).toMatch(/\*\*\*/);

    const o = await offer();
    expect(o.limit).toBe(VADE_POLICY.starterLimit * 2);
    expect(o.limitReasons.some((r: any) => r.effect === "artirir" && /numara doğrulandı, 3\+ yıllık faturalı hat, hat sahibi eşleşti/.test(r.text))).toBe(true);

    await call("PUT", "/account/consents", "fresh", { kind: "operator_kredi", granted: false });
    expect((await offer()).limit).toBe(VADE_POLICY.starterLimit);
    await call("PUT", "/account/consents", "fresh", { kind: "operator_kredi", granted: true });
  }, 60_000);

  it("başka cihazdan doğrulama başarısızsa artış yok", async () => {
    const phone = toE164(DEMO_EXTRA_PHONES.fresh)!;
    integrations.operator.simulateDeviceMismatch(phone, true);
    const v = await call("POST", "/vade/operator/dogrula", "fresh");
    expect(v.body).toMatchObject({ ok: false, trust: { level: "yok", next: "dogrula" } });
    expect((await offer()).limit).toBe(VADE_POLICY.starterLimit);
    integrations.operator.simulateDeviceMismatch(phone, false);
  }, 60_000);

  it("arama yönlendirme açıkken vadeli alım ve IBAN değişikliği durur, kapatınca hemen açılır", async () => {
    const fresh = toE164(DEMO_EXTRA_PHONES.fresh)!;
    integrations.operator.simulateForwarding(fresh, true);
    const o = await offer();
    expect(o.eligible).toBe(false);
    expect(o.blocker).toMatch(/arama yönlendirme açık.*kapattığınızda hemen açılır/);
    integrations.operator.simulateForwarding(fresh, false);
    expect((await offer()).eligible).toBe(true);

    const [s1] = await handle.db.select({ phone: users.phone }).from(users).where(eq(users.email, DEMO_ACCOUNTS.seller1));
    integrations.operator.simulateForwarding(toE164(s1!.phone)!, true);
    const r = await call("PATCH", "/orgs/me", "s1", { iban: "TR320010009999901234567890" });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("CALL_FORWARDING_HOLD");
    const [hold] = await handle.db.select().from(auditLog).where(eq(auditLog.action, "OPERATOR_HOLD"));
    expect(hold!.data).toMatchObject({ action: "IBAN_CHANGE", cause: "yonlendirme" });
    integrations.operator.simulateForwarding(toE164(s1!.phone)!, false);
  }, 60_000);
});
