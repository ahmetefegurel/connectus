import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { createDb, type DbHandle } from "./db/client";
import { mockIntegrations } from "./integrations";
import { RateLimiter } from "./lib/security";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seed } from "./seed-data";

describe("güvenlik", () => {
  let handle: DbHandle;
  let app: FastifyInstance; // gerçek ortam gibi: istek sınırı açık, geliştirme uçları kapalı, kökenler kısıtlı
  const inject = (a: FastifyInstance, method: string, url: string, payload?: object, headers: Record<string, string> = {}) =>
    a.inject({ method: method as "GET", url, payload, headers });

  beforeAll(async () => {
    handle = await createDb();
    await seed(handle.db);
    app = await buildApp({
      db: handle.db,
      integrations: mockIntegrations(),
      jwtSecret: "s".repeat(40),
      rateLimit: true,
      production: true,
      corsOrigins: ["https://algotur.example"],
    });
  }, 120_000);
  afterAll(async () => {
    await app.close();
    await handle.close();
  });

  it("her yanıtta güvenlik başlıkları var", async () => {
    const r = await inject(app, "GET", "/health");
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(r.headers["x-frame-options"]).toBe("DENY");
    expect(r.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(r.headers["strict-transport-security"]).toContain("max-age=");
  });

  it("CORS yalnızca izinli siteye açık", async () => {
    const ok = await inject(app, "GET", "/health", undefined, { origin: "https://algotur.example" });
    expect(ok.headers["access-control-allow-origin"]).toBe("https://algotur.example");
    const evil = await inject(app, "GET", "/health", undefined, { origin: "https://kotu-site.example" });
    expect(evil.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("geliştirme uçları ve hızlı girişler kapalı", async () => {
    expect((await inject(app, "POST", "/dev/jobs/auto-release")).statusCode).toBe(404);
    expect((await inject(app, "POST", "/auth/login", { email: "admin", password: "admin" })).statusCode).toBe(401);
  });

  it("imzasız ya da 'none' algoritmalı belirteç reddedilir", async () => {
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const forged = `${b64({ alg: "none", typ: "JWT" })}.${b64({ userId: "x", orgId: "x", orgType: "BUYER", role: "ADMIN" })}.`;
    expect((await inject(app, "GET", "/me", undefined, { authorization: `Bearer ${forged}` })).statusCode).toBe(401);
  });

  it("ödeme altyapısı yokken ücretli pakete ücretsiz geçilemez", async () => {
    const login = await inject(app, "POST", "/auth/login", { email: DEMO_ACCOUNTS.seller1, password: DEMO_PASSWORD });
    const token = login.json().token as string;
    const r = await inject(app, "POST", "/membership/subscribe", { tier: "ALTIN", period: "YEARLY" }, { authorization: `Bearer ${token}` });
    expect(r.statusCode).toBe(503);
    expect(r.json().code).toBe("SUBSCRIPTION_PAYMENT_UNAVAILABLE");
  });

  it("e-posta büyük/küçük harf duyarsız; olmayan kullanıcıda da aynı hata", async () => {
    const r = await inject(app, "POST", "/auth/login", { email: DEMO_ACCOUNTS.buyer.toUpperCase(), password: DEMO_PASSWORD });
    expect(r.statusCode).toBe(200);
    const none = await inject(app, "POST", "/auth/login", { email: "yok@yok.test", password: "x" });
    expect(none.statusCode).toBe(401);
    expect(none.json().code).toBe("INVALID_CREDENTIALS");
  });

  it("kaba kuvvet girişi 10 denemeden sonra durdurulur", async () => {
    const headers = { "x-forwarded-for": "1.2.3.4" }; // trustProxy kapalı: IP yine de inject'in IP'si, sayaç ayrı uygulama ile temiz
    const a = await buildApp({ db: handle.db, integrations: mockIntegrations(), jwtSecret: "s".repeat(40), rateLimit: true });
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await inject(a, "POST", "/auth/login", { email: DEMO_ACCOUNTS.buyer, password: "yanlis" }, headers)).statusCode);
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
    expect(codes[10]).toBe(429);
    await a.close();
  });

  it("sınırlayıcı pencere dolunca sıfırlanır", () => {
    let t = 0;
    const l = new RateLimiter(() => t);
    expect(l.hit("k", 2, 1000)).toBeNull();
    expect(l.hit("k", 2, 1000)).toBeNull();
    expect(l.hit("k", 2, 1000)).toBe(1);
    t = 1001;
    expect(l.hit("k", 2, 1000)).toBeNull();
  });
});
