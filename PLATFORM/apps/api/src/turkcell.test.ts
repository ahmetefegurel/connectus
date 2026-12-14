import { and, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { createDb, type DbHandle } from "./db/client";
import { auditLog, checkouts, orders, organizations, products, productVariants, vadePlans } from "./db/schema";
import { DEV_WEBHOOK_SECRET, mockIntegrations } from "./integrations";
import { applyIntegrationProfile, integrationLabels, integrationProfile } from "./integrations/profile";
import { signBody, verifySignature } from "./integrations/signing";
import { SimulatedBip } from "./integrations/turkcell";
import { runVadeCollections } from "./modules/vade/plans";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seed } from "./seed-data";

const DAY = 86_400_000;
const ADDR = { fullName: "Kerem Yıldırım", phone: "05000000101", city: "İstanbul", district: "Başakşehir", line: "İkitelli OSB 1. Cadde No: 5" };

describe("entegrasyon profili", () => {
  it("varsayılan Turkcell: Paycell + Financell + BiP; genel profil adsız", () => {
    expect(integrationProfile({})).toBe("turkcell");
    const t = integrationLabels(applyIntegrationProfile(mockIntegrations(), { production: false, env: {} }));
    expect(t.payment).toMatchObject({ name: "paycell", label: "Paycell (simülasyon)", simulated: true });
    expect(t.financing).toMatchObject({ name: "financell", label: "Financell (simülasyon)" });
    expect(t.notifier).toMatchObject({ name: "bip", label: "BiP (simülasyon)" });
    const g = integrationLabels(applyIntegrationProfile(mockIntegrations(), { production: false, env: { ENTEGRASYON_PROFILI: "genel" } }));
    expect(g.payment.name).toBe("mock");
    expect(g.financing.label).toBe("Finansman ortağı (simülasyon)");
    expect(() => integrationProfile({ ENTEGRASYON_PROFILI: "vodafone" })).toThrow(/turkcell/);
  });

  it("prod'da webhook anahtarları zorunlu; verilen anahtar kullanılır", async () => {
    expect(() => applyIntegrationProfile(mockIntegrations(), { production: true, env: {} })).toThrow(/PSP_WEBHOOK_SECRET/);
    expect(() => applyIntegrationProfile(mockIntegrations(), { production: true, env: { PSP_WEBHOOK_SECRET: "x" } })).toThrow(/FINANSMAN_WEBHOOK_SECRET/);
    const i = applyIntegrationProfile(mockIntegrations(), { production: true, env: { PSP_WEBHOOK_SECRET: "psp-s3cret", FINANSMAN_WEBHOOK_SECRET: "fin-s3cret" } });
    const body = '{"event":"payment.succeeded"}';
    expect(i.psp.verifyWebhook(signBody("psp-s3cret", body), body)).toBe(true);
    expect(i.psp.verifyWebhook(signBody(DEV_WEBHOOK_SECRET, body), body)).toBe(false);
    expect(i.financing.verifyWebhook(signBody("fin-s3cret", body), body)).toBe(true);
  });

  it("imza sabit sürede ve ham gövde üzerinden doğrulanır", () => {
    const raw = '{ "b": 2, "a": 1 }';
    expect(verifySignature("k", signBody("k", raw), raw)).toBe(true);
    expect(verifySignature("k", signBody("k", raw), JSON.stringify(JSON.parse(raw)))).toBe(false);
    expect(verifySignature("k", undefined, raw)).toBe(false);
    expect(verifySignature("k", "sha256=kisa", raw)).toBe(false);
  });
});

describe("Turkcell profiliyle uçtan uca: Paycell ödeme, Financell vade, BiP bildirim", () => {
  let handle: DbHandle;
  let app: FastifyInstance;
  let bip: SimulatedBip;
  let t = new Date("2026-12-14T09:00:00Z");
  const clock = { now: () => new Date(t) };
  const tok: Record<string, string> = {};

  async function call(method: "GET" | "POST", url: string, who: string | null, payload?: unknown, headers: Record<string, string> = {}) {
    const res = await app.inject({ method, url, payload: payload as object | undefined, headers: { ...(who ? { authorization: `Bearer ${tok[who]}` } : {}), ...headers } });
    return { status: res.statusCode, body: res.json() as any };
  }
  const cartLine = async (sellerKey: string) => {
    const [seller] = await handle.db.select({ id: organizations.id }).from(organizations).where(eq(organizations.pspSubMerchantKey, `sm_demo_${sellerKey}`));
    const [row] = await handle.db
      .select({ variantId: productVariants.id, moq: products.moqPacks })
      .from(productVariants)
      .innerJoin(products, eq(productVariants.productId, products.id))
      .where(and(eq(products.sellerOrgId, seller!.id), eq(products.status, "ACTIVE")))
      .limit(1);
    return { variantId: row!.variantId, packs: row!.moq };
  };
  const notices = (entityId: string) =>
    handle.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityId, entityId), inArray(auditLog.action, ["NOTIFY_SENT", "NOTIFY_SKIPPED", "NOTIFY_FAILED"])));

  beforeAll(async () => {
    handle = await createDb();
    await seed(handle.db);
    const integrations = applyIntegrationProfile(mockIntegrations(), { production: false, env: {} });
    bip = integrations.notifier as SimulatedBip;
    app = await buildApp({ db: handle.db, integrations, jwtSecret: "t", llm: null, clock, enableDevRoutes: true });
    for (const [k, email] of [
      ["ops", DEMO_ACCOUNTS.admin],
      ["buyer", DEMO_ACCOUNTS.buyer],
    ] as const)
      tok[k] = (await app.inject({ method: "POST", url: "/auth/login", payload: { email, password: DEMO_PASSWORD } })).json().token;
  }, 120_000);
  afterAll(async () => {
    await app?.close();
    await handle?.close();
  });

  it("adlar herkese açık uçtan okunur", async () => {
    const r = await call("GET", "/entegrasyonlar", null);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ payment: { label: "Paycell (simülasyon)" }, financing: { label: "Financell (simülasyon)" }, notifier: { label: "BiP (simülasyon)" } });
  });

  it("vadeli sipariş: ödeme Paycell'de, vade Financell'de, alıcıya ve satıcıya BiP gider", async () => {
    const items = [await cartLine("mh-kayseri-teker")];
    const r = await call("POST", "/checkout", "buyer", { items, method: "BANK_TRANSFER", installments: 1, shippingAddress: ADDR, vade: { days: 30 } });
    expect(r.status).toBe(201);
    const [c] = await handle.db.select().from(checkouts).where(eq(checkouts.id, r.body.checkoutId));
    expect(c!.pspPaymentId).toMatch(/^PCL-/);
    if (!r.body.paid) expect((await call("POST", `/dev/psp/complete/${r.body.checkoutId}`, "buyer")).status).toBe(200);

    const [plan] = await handle.db.select().from(vadePlans).where(eq(vadePlans.checkoutId, r.body.checkoutId));
    expect(plan!.partner).toBe("financell");
    expect(plan!.partnerRef).toMatch(/^FNC-/);

    const buyerNotes = await notices(plan!.id);
    expect(buyerNotes.map((n) => [n.action, n.data.kind])).toContainEqual(["NOTIFY_SENT", "vade_basladi"]);
    expect(buyerNotes[0]!.data.to).toMatch(/\*\*\*/); // numara maskeli
    expect(bip.outbox.some((m) => m.kind === "vade_basladi" && m.toPhone === "+905000000101")).toBe(true);

    const [o] = await handle.db.select().from(orders).where(eq(orders.checkoutId, r.body.checkoutId));
    const sellerNotes = await notices(o!.id);
    expect(sellerNotes).toHaveLength(1);
    expect(sellerNotes[0]!.data.kind).toBe("odeme_alindi");

    // Vadeye 7 gün kala hatırlatma hem planda hem BiP'te; aynı gün ikinci kez gönderilmez
    t = new Date(plan!.dueDate!.getTime() - 7 * DAY + 3_600_000);
    await runVadeCollections(app.ctx);
    await runVadeCollections(app.ctx);
    const reminders = bip.outbox.filter((m) => m.ref === plan!.id && m.kind === "vade_7_gun_once");
    expect(reminders).toHaveLength(1);
    expect(reminders[0]!.text).toMatch(/^Al Götür: Vadeli alım ödemenizin son günü/);

    const ops = await call("GET", "/admin/bildirimler", "ops");
    expect(ops.status).toBe(200);
    expect(ops.body.channel.label).toBe("BiP (simülasyon)");
    expect(ops.body.items.some((i: any) => i.kind === "vade_7_gun_once" && i.status === "gonderildi")).toBe(true);
    expect((await call("GET", "/admin/bildirimler", "buyer")).status).toBe(403);
  }, 120_000);

  it("webhook: ham gövdeye atılan imza geçer, gövde değişirse ya da imza yoksa 401, bozuk JSON 400", async () => {
    // Anahtar sırası ve boşluklar JSON.stringify'dan farklı: imza ham metne atıldığı için yine geçerli
    const raw = '{ "amount": 1, "pspPaymentId": "PCL-yok", "event": "payment.succeeded" }';
    const send = (body: string, sig?: string) =>
      app.inject({ method: "POST", url: "/webhooks/psp", payload: body, headers: { "content-type": "application/json", ...(sig ? { "x-psp-signature": sig } : {}) } });
    expect((await send(raw, signBody(DEV_WEBHOOK_SECRET, raw))).statusCode).toBe(404); // imza geçti, ödeme yok
    expect((await send(raw.replace('"amount": 1', '"amount": 2'), signBody(DEV_WEBHOOK_SECRET, raw))).statusCode).toBe(401);
    expect((await send(raw)).statusCode).toBe(401);
    expect((await send("{bozuk", signBody(DEV_WEBHOOK_SECRET, "{bozuk"))).statusCode).toBe(400);
    // Diğer uçların JSON işleyişi değişmedi
    expect((await call("POST", "/vade/teklif", "buyer", { items: [await cartLine("mh-kayseri-teker")] })).status).toBe(200);
  }, 60_000);
});
