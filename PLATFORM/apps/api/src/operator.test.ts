import { and, eq, gte } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { createDb, type DbHandle } from "./db/client";
import { auditLog, organizations, products, productVariants, users } from "./db/schema";
import { mockIntegrations, type MockOperatorSignals } from "./integrations";
import { CamaraOperatorSignals } from "./integrations/camara";
import { demoOperatorLines } from "./modules/operator/demo-lines";
import { checkHolder, lineLevel, maskPhone, splitName, toE164 } from "./modules/operator/signals";
import { buyerLimit, type BuyerHistory } from "./modules/vade/policy";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seed } from "./seed-data";

const H = 3_600_000;

describe("operatör sinyali kuralları", () => {
  it("Türkiye cep numarasını E.164'e çevirir, maskeler", () => {
    for (const raw of ["05321234567", "5321234567", "905321234567", "+90 532 123 45 67", "0 (532) 123 45 67"]) expect(toE164(raw)).toBe("+905321234567");
    expect(toE164("02121234567")).toBeNull();
    expect(toE164("123")).toBeNull();
    expect(toE164(null)).toBeNull();
    expect(maskPhone("+905321234567")).toBe("+90 532 *** ** 67");
  });

  it("SIM değişikliği 72 saat içinde yüksek, 30 güne kadar dikkat, sonra temiz", () => {
    const now = new Date("2026-12-14T10:00:00Z");
    expect(lineLevel(null, now).level).toBe("temiz");
    const fresh = lineLevel(new Date(now.getTime() - 20 * H), now);
    expect(fresh.level).toBe("yuksek");
    expect(fresh.text).toMatch(/20 saat önce/);
    expect(fresh.restrictions).toEqual(["IBAN değişikliği", "Vadeli alım"]);
    expect(lineLevel(new Date(now.getTime() - 71 * H), now).level).toBe("yuksek");
    expect(lineLevel(new Date(now.getTime() - 73 * H), now).level).toBe("dikkat");
    expect(lineLevel(new Date(now.getTime() - 9 * 24 * H), now).text).toMatch(/9 gün önce/);
    expect(lineLevel(new Date(now.getTime() - 31 * 24 * H), now).level).toBe("temiz");
  });

  it("vade: SIM'i yeni değişen alıcıya vade kapalı, takipteki alıcının limiti yarıya iner", () => {
    const h: BuyerHistory = { verified: true, completedOrders: 4, completedVolume: 100_000_00, disputes: 0, unpaidCheckouts: 0 };
    const clean = buyerLimit({ ...h, line: { level: "temiz", text: "İzlenen dönemde SIM değişikliği yok" } });
    const watch = buyerLimit({ ...h, line: { level: "dikkat", text: "Hatta 9 gün önce SIM değişikliği yapılmış" } });
    const hold = buyerLimit({ ...h, line: { level: "yuksek", text: "Hatta 20 saat önce SIM değişikliği yapılmış" } });
    expect(clean.limit).toBe(75_000_00);
    expect(watch.limit).toBe(37_000_00);
    expect(watch.reasons.some((r) => r.effect === "azaltir" && /yarıya/.test(r.text))).toBe(true);
    expect(hold.limit).toBe(0);
    expect(hold.blocker).toMatch(/72 saat vadeli alım kapalı/);
    // Sinyal yoksa (telefon yok, kapsam dışı) limit değişmez
    expect(buyerLimit({ ...h, line: { level: "bilinmiyor", text: "Kayıtlı cep telefonu yok" } }).limit).toBe(clean.limit);
  });

  it("hat sahibi eşleşmesi: ad soyad ayrılır, eşleşmeyen ad uyarı metni üretir", async () => {
    expect(splitName("Ayşe Nur Öztürk")).toEqual({ givenName: "Ayşe Nur", familyName: "Öztürk" });
    const { operator } = mockIntegrations({ "+905000000203": { holder: { givenName: "Hasan", familyName: "Öztürk" } } });
    const other = await checkHolder(operator, { fullName: "Ayşe Öztürk", phone: "05000000203" });
    expect(other.result).toBe("false");
    expect(other.score).toBe(55);
    expect(other.text).toMatch(/başka biri adına/);
    expect((await checkHolder(operator, { fullName: "hasan öztürk", phone: "05000000203" })).result).toBe("true");
    expect((await checkHolder(operator, { fullName: "Ayşe Öztürk", phone: null })).result).toBe("telefon_yok");
  });
});

describe("CAMARA ağ geçidi adaptörü", () => {
  it("SIM Swap ve KYC Match isteklerini CAMARA biçiminde gönderir, yanıtı çevirir", async () => {
    const sent: { url: string; body: any; auth: string | null }[] = [];
    const fakeFetch = (async (url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init.body)), auth: new Headers(init.headers).get("authorization") });
      if (url.endsWith("/retrieve-date")) return new Response(JSON.stringify({ latestSimChange: "2026-12-13T14:00:00Z" }), { status: 200 });
      return new Response(JSON.stringify({ givenNameMatch: "false", givenNameMatchScore: 42, familyNameMatch: "true" }), { status: 200 });
    }) as unknown as typeof fetch;
    const op = new CamaraOperatorSignals({ baseUrl: "https://gw.example/", getToken: async () => "tkn", fetch: fakeFetch });
    const swap = await op.simSwapDate("+905321234567");
    expect(swap).toEqual({ supported: true, latestSimChange: new Date("2026-12-13T14:00:00Z") });
    const kyc = await op.kycMatch("+905321234567", { givenName: "Ayşe", familyName: "Öztürk" });
    expect(kyc).toEqual({ supported: true, nameMatch: "false", nameMatchScore: 42 });
    expect(sent[0]).toEqual({ url: "https://gw.example/sim-swap/v1/retrieve-date", body: { phoneNumber: "+905321234567" }, auth: "Bearer tkn" });
    expect(sent[1]!.body).toEqual({ phoneNumber: "+905321234567", givenName: "Ayşe", familyName: "Öztürk" });
  });

  it("hata, zaman aşımı ya da kapsam dışı numara karar verdirmez (supported=false)", async () => {
    const notFound = (async () => new Response(JSON.stringify({ code: "NOT_FOUND" }), { status: 404 })) as unknown as typeof fetch;
    const down = (async () => {
      throw new Error("ECONNRESET");
    }) as unknown as typeof fetch;
    for (const f of [notFound, down]) {
      const op = new CamaraOperatorSignals({ baseUrl: "https://gw.example", getToken: async () => "t", fetch: f });
      expect(await op.simSwapDate("+905321234567")).toEqual({ supported: false, latestSimChange: null });
      expect((await op.kycMatch("+905321234567", { givenName: "A", familyName: "B" })).supported).toBe(false);
    }
  });
});

describe("operatör sinyali uçları (demo verisiyle)", () => {
  let handle: DbHandle;
  let app: FastifyInstance;
  let integrations: ReturnType<typeof mockIntegrations>;
  const tok: Record<string, string> = {};
  async function call(method: "GET" | "POST" | "PATCH", url: string, who: string, payload?: unknown) {
    const res = await app.inject({ method, url, payload: payload as object | undefined, headers: { authorization: `Bearer ${tok[who]}` } });
    return { status: res.statusCode, body: res.json() as any };
  }
  const orgOf = async (email: string) => {
    const [u] = await handle.db.select({ orgId: users.orgId, id: users.id }).from(users).where(eq(users.email, email));
    return u!;
  };
  const cartLine = async (sellerKey: string) => {
    const [seller] = await handle.db.select({ id: organizations.id }).from(organizations).where(eq(organizations.pspSubMerchantKey, `sm_demo_${sellerKey}`));
    const [row] = await handle.db
      .select({ variantId: productVariants.id, moq: products.moqPacks })
      .from(productVariants)
      .innerJoin(products, eq(productVariants.productId, products.id))
      .where(and(eq(products.sellerOrgId, seller!.id), eq(products.status, "ACTIVE"), gte(productVariants.stockPacks, products.moqPacks)))
      .limit(1);
    return { variantId: row!.variantId, packs: row!.moq };
  };

  beforeAll(async () => {
    handle = await createDb();
    await seed(handle.db);
    integrations = mockIntegrations(demoOperatorLines());
    app = await buildApp({ db: handle.db, integrations, jwtSecret: "t", llm: null, enableDevRoutes: true });
    for (const [k, email] of [
      ["ops", DEMO_ACCOUNTS.admin],
      ["buyer", DEMO_ACCOUNTS.buyer],
      ["s1", DEMO_ACCOUNTS.seller1],
      ["s2", DEMO_ACCOUNTS.seller2],
    ] as const)
      tok[k] = (await app.inject({ method: "POST", url: "/auth/login", payload: { email, password: DEMO_PASSWORD } })).json().token;
  }, 120_000);
  afterAll(async () => {
    await app.close();
    await handle.close();
  });

  it("demo hesaplara telefon atanır", async () => {
    const [u] = await handle.db.select({ phone: users.phone }).from(users).where(eq(users.email, DEMO_ACCOUNTS.seller2));
    expect(toE164(u!.phone)).toBe("+905000000202");
  });

  it("SIM'i 20 saat önce değişen satıcı IBAN değiştiremez, denemesi kayda geçer", async () => {
    const newIban = "TR320010009999901234567890";
    const r = await call("PATCH", "/orgs/me", "s2", { iban: newIban });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("SIM_SWAP_HOLD");
    expect(r.body.message).toMatch(/72 saat IBAN değiştirilemez/);
    const { orgId } = await orgOf(DEMO_ACCOUNTS.seller2);
    const [org] = await handle.db.select({ iban: organizations.iban }).from(organizations).where(eq(organizations.id, orgId));
    expect(org!.iban).not.toBe(newIban);
    const holds = await handle.db.select().from(auditLog).where(eq(auditLog.action, "OPERATOR_HOLD"));
    expect(holds).toHaveLength(1);
    // Aynı IBAN'ı yeniden kaydetmek ve IBAN dışındaki alanlar engellenmez
    expect((await call("PATCH", "/orgs/me", "s2", { iban: org!.iban })).status).toBe(200);
    expect((await call("PATCH", "/orgs/me", "s2", { district: "Başakşehir" })).status).toBe(200);
  });

  it("temiz hatlı satıcı IBAN değiştirebilir", async () => {
    expect((await call("PATCH", "/orgs/me", "s1", { iban: "TR320010009999901234567890" })).status).toBe(200);
  });

  it("alıcının hattında SIM değişince vadeli alım kapanır, geri alınınca açılır", async () => {
    const items = [await cartLine("mh-kayseri-teker")];
    const before = await call("POST", "/vade/teklif", "buyer", { items });
    expect(before.body.blocker).toBeUndefined();
    const buyer = await orgOf(DEMO_ACCOUNTS.buyer);
    expect((await call("POST", "/admin/operator/simule", "ops", { userId: buyer.id, swapped: true })).status).toBe(200);
    const after = await call("POST", "/vade/teklif", "buyer", { items });
    expect(after.body.eligible).toBe(false);
    expect(after.body.blocker).toMatch(/SIM değişikliği/);
    expect(after.body.payNow).toBe(after.body.amount);
    await call("POST", "/admin/operator/simule", "ops", { userId: buyer.id, swapped: false });
    expect((await call("POST", "/vade/teklif", "buyer", { items })).body.blocker).toBeUndefined();
  });

  it("satıcı dosyası: hat başka biri adına kayıtlıysa uyarı, onayı engellemez", async () => {
    const { orgId } = await orgOf(DEMO_ACCOUNTS.seller3);
    const d = (await call("GET", `/admin/sellers/${orgId}/dosya`, "ops")).body;
    const hat = d.checks.find((c: any) => c.key === "hat");
    expect(hat.status).toBe("uyari");
    expect(hat.detail).toMatch(/başka biri adına/);
    expect(d.blockers).not.toContain("Operatör hat kontrolü");
    expect(d.people[0].holder.result).toBe("false");
    const s1 = (await call("GET", `/admin/sellers/${(await orgOf(DEMO_ACCOUNTS.seller1)).orgId}/dosya`, "ops")).body;
    expect(s1.checks.find((c: any) => c.key === "hat").status).toBe("gecti");
  });

  it("risk merkezi, menü ve operatör sayfası SIM'i yeni değişen hattı gösterir", async () => {
    const rc = (await call("GET", "/admin/risk-merkezi", "ops")).body;
    const kaya = rc.lines.find((l: any) => /Kaya/.test(l.org));
    expect(kaya.level).toBe("yuksek");
    expect(kaya.masked).toBe("+90 500 *** ** 02");
    expect(rc.summary.lineHolds).toBe(1);
    expect(rc.sellers.find((s: any) => /Kaya/.test(s.name)).signals.some((g: any) => g.key === "hat")).toBe(true);
    expect((await call("GET", "/admin/ozet", "ops")).body.lineHolds).toBe(1);
    const ov = (await call("GET", "/admin/operator", "ops")).body;
    expect(ov.operator).toBe("mock");
    expect(ov.canSimulate).toBe(true);
    expect(ov.rows[0].line.level).toBe("yuksek");
    expect(ov.summary.holderMismatch).toBe(1);
    expect(ov.holds[0].action).toBe("IBAN değişikliği");
    // Tam numara yanıtta yok
    expect(JSON.stringify(ov)).not.toContain("5000000202");
  }, 60_000);

  it("operatör uçları yalnızca operasyon ekibine; simülasyon yalnızca geliştirmede", async () => {
    expect((await call("GET", "/admin/operator", "buyer")).status).toBe(403);
    const buyer = await orgOf(DEMO_ACCOUNTS.buyer);
    expect((await call("POST", "/admin/operator/simule", "s1", { userId: buyer.id, swapped: true })).status).toBe(403);
    const prod = await buildApp({ db: handle.db, integrations, jwtSecret: "t", llm: null, enableDevRoutes: false });
    const res = await prod.inject({ method: "POST", url: "/admin/operator/simule", payload: { userId: buyer.id, swapped: true }, headers: { authorization: `Bearer ${tok.ops}` } });
    expect(res.statusCode).toBe(404);
    await prod.close();
    expect((integrations.operator as MockOperatorSignals).calls.length).toBeGreaterThan(0);
  });
});
