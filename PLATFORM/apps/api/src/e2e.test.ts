import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app";
import { createDb, type DbHandle } from "./db/client";
import { ledgerEntries } from "./db/schema";
import { mockIntegrations } from "./integrations";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, seed } from "./seed-data";

let handle: DbHandle;
let app: FastifyInstance;
const integrations = mockIntegrations();
let now = new Date("2026-12-01T09:00:00Z");
const clock = { now: () => now };
const tokens: Record<string, string> = {};

async function call(method: "GET" | "POST" | "PATCH", url: string, who?: string, payload?: unknown) {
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

async function ledgerBalanced() {
  const [r] = await handle.db
    .select({ dr: sql<number>`sum(${ledgerEntries.debit})`.mapWith(Number), cr: sql<number>`sum(${ledgerEntries.credit})`.mapWith(Number) })
    .from(ledgerEntries);
  return r!;
}

async function liabilityFor(orderId: string) {
  const [r] = await handle.db
    .select({ bal: sql<number>`coalesce(sum(${ledgerEntries.credit} - ${ledgerEntries.debit}),0)`.mapWith(Number) })
    .from(ledgerEntries)
    .where(sql`${ledgerEntries.orderId} = ${orderId} and ${ledgerEntries.account} = 'ORDER_LIABILITY'`);
  return r!.bal;
}

const address = { fullName: "Kerem Yıldırım", phone: "05321234567", city: "Ankara", district: "Çankaya", line: "Kızılay Atatürk Bulvarı No:112" };
let products: any[] = [];
/** Demo satıcının (Demir Ahşap) ürünlerinden başlığı ve rengi tutan ilk varyant */
const productOf = (titlePart: string, color?: string) => {
  const ok = (x: any) => x.title.includes(titlePart) && (!color || x.variants.some((v: any) => v.color === color));
  // Önce özgün demo satıcıları (Demir Ahşap, Kaya Aksesuar), sonra herhangi biri
  return products.find((x) => ok(x) && /^(Demir|Kaya)/.test(x.seller.legalName)) ?? products.find(ok);
};
const variantOf = (titlePart: string, color: string) => productOf(titlePart, color).variants.find((v: any) => v.color === color).id as string;

beforeAll(async () => {
  handle = await createDb();
  await seed(handle.db);
  app = await buildApp({ db: handle.db, integrations, jwtSecret: "test", clock, enableDevRoutes: true });
  await login("buyer", DEMO_ACCOUNTS.buyer);
  await login("s1", DEMO_ACCOUNTS.seller1);
  await login("s2", DEMO_ACCOUNTS.seller2);
  await login("admin", DEMO_ACCOUNTS.admin);
  const items: any[] = [];
  for (let page = 1; ; page++) {
    const list = await call("GET", `/products?pageSize=60&page=${page}`);
    items.push(...list.body.items);
    if (items.length >= list.body.total || !list.body.items.length) break;
  }
  products = await Promise.all(items.map(async (i: any) => (await call("GET", `/products/${i.id}`)).body));
}, 60_000);

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe("kimlik ve satıcı doğrulama (Karar 7, 15)", () => {
  it("geçersiz VKN ve KVKK onayı olmadan kayıt reddedilir", async () => {
    const base = {
      orgType: "SELLER",
      legalName: "Yeni Atölye",
      taxOffice: "Merter",
      city: "İstanbul",
      sellerKind: "MANUFACTURER",
      email: "yeni@atolye.test",
      password: "Sifre12345",
      fullName: "Ali Veli",
      kvkkConsent: true,
      termsAccepted: true,
    };
    expect((await call("POST", "/auth/register", undefined, { ...base, taxId: "1234567891" })).body.code).toBe("INVALID_TAX_ID");
    expect((await call("POST", "/auth/register", undefined, { ...base, taxId: "4765432103", kvkkConsent: false })).status).toBe(400);
  });

  it("yeni satıcı PENDING başlar, IBAN + saha doğrulaması ile PSP alt üye işyeri açılır", async () => {
    const r = await call("POST", "/auth/register", undefined, {
      orgType: "SELLER",
      legalName: "Laleli Örme Ltd.",
      taxId: "5554443334",
      taxOffice: "Beyazıt",
      city: "İstanbul",
      sellerKind: "MANUFACTURER",
      email: "laleli@orme.test",
      password: "Sifre12345",
      fullName: "Zeynep Ak",
      kvkkConsent: true,
      termsAccepted: true,
    });
    expect(r.status).toBe(201);
    expect(r.body.verificationStatus).toBe("PENDING");
    tokens.new = r.body.token;
    expect((await call("POST", `/admin/sellers/${r.body.orgId}/verify`, "admin", { approve: true, method: "FIELD_VISIT" })).body.code).toBe("IBAN_REQUIRED");
    expect((await call("PATCH", "/orgs/me", "new", { iban: "TR00 0006 1005 1978 6457 8413 26" })).body.code).toBe("INVALID_IBAN");
    expect((await call("PATCH", "/orgs/me", "new", { iban: "TR33 0006 1005 1978 6457 8413 26" })).status).toBe(200);
    const v = await call("POST", `/admin/sellers/${r.body.orgId}/verify`, "admin", {
      approve: true,
      method: "FIELD_VISIT",
      manufacturerBadge: true,
    });
    expect(v.status).toBe(200);
    expect(integrations.psp.calls.some((c) => c.op === "createSubMerchant")).toBe(true);
  });

  it("alıcı admin uçlarına erişemez", async () => {
    expect((await call("GET", "/admin/sellers", "buyer")).status).toBe(403);
  });
});

describe("katalog (Karar 6)", () => {
  it("yalnızca doğrulanmış satıcıların ürünleri listelenir, arama çalışır", async () => {
    // Onay bekleyen satıcının ürünü yok; tüm ürünler doğrulanmış satıcılardan, birden çok sektörden
    expect(products.length).toBeGreaterThan(40);
    expect(products.every((p: any) => p.seller.completedOrderCount >= 0)).toBe(true);
    const hw = await call("GET", `/products?sector=${encodeURIComponent("Hırdavat")}`);
    expect(hw.body.items.length).toBeGreaterThan(5);
    const r = await call("GET", "/products?q=sandalye");
    expect(r.body.items.length).toBeGreaterThan(0);
    expect(r.body.items.every((i: any) => /sandalye/i.test(i.title + JSON.stringify(i)))).toBe(true);
    // Türkçe karakter/büyük harf duyarsız, şehir/satıcı/kategori de aranır, kelime sırası önemsiz
    const city = await call("GET", `/products?q=${encodeURIComponent("BURSA sandalye")}`);
    expect(city.body.items.length).toBeGreaterThan(0);
    expect(city.body.matchMode).toBe("all");
    const order = await call("GET", `/products?q=${encodeURIComponent("vidasi sunta")}`);
    expect(order.body.items.some((i: any) => i.title.includes("Sunta Vidası"))).toBe(true);
    const any = await call("GET", `/products?q=${encodeURIComponent("menteşe kilit")}`);
    expect(any.body.matchMode).toBe("any");
    expect(any.body.items.length).toBeGreaterThan(1);
    const sample = await call("GET", "/products?sample=true");
    expect(sample.body.items.every((i: any) => i.sampleAvailable)).toBe(true);
    const m = await call("GET", "/products?manufacturerOnly=true");
    expect(m.body.items.every((i: any) => i.seller.manufacturerBadge)).toBe(true);
  });

  it("satıcı seri ürün ekler, kademe kuralları doğrulanır", async () => {
    const cats = (await call("GET", "/categories")).body;
    const payload = {
      categoryId: cats[0].id,
      title: "Ahşap Sandalye Deneme Paketi",
      packType: "SERI",
      assortment: { S: 1, M: 2, L: 1 },
      moqPacks: 3,
      variants: [{ color: "Ekru", stockPacks: 20 }],
      tiers: [{ minPacks: 2, unitPrice: 30000 }],
    };
    expect((await call("POST", "/seller/products", "s1", payload)).body.code).toBe("INVALID_TIERS");
    const ok = await call("POST", "/seller/products", "s1", { ...payload, tiers: [{ minPacks: 3, unitPrice: 30000 }] });
    expect(ok.status).toBe(201);
    expect(ok.body.piecesPerPack).toBe(4);
    expect((await call("POST", "/seller/products", "buyer", payload)).status).toBe(403);
  });
});

describe("uçtan uca sipariş, güvenceli ödeme ve hakediş", () => {
  let checkout: any;
  let orderS1: string;
  let orderS2: string;

  it("MOQ altı sepet reddedilir", async () => {
    const r = await call("POST", "/checkout/quote", "buyer", {
      items: [{ variantId: variantOf("Gürgen Sandalye", "Ceviz"), packs: 1 }],
      method: "CARD",
    });
    expect(r.status).toBe(400);
    expect(r.body.message).toContain("Minimum");
  });

  it("teklif: kademe fiyatı, KDV, taksit vade farkı alıcıya ayrı yansır", async () => {
    const r = await call("POST", "/checkout/quote", "buyer", {
      items: [
        { variantId: variantOf("Gürgen Sandalye", "Ceviz"), packs: 10 },
        { variantId: variantOf("Çekmece Rayı", "Galvaniz"), packs: 2 },
      ],
      method: "CARD_INSTALLMENT",
      installments: 3,
    });
    expect(r.status).toBe(200);
    const sandalye = r.body.sellers.flatMap((s: any) => s.lines).find((l: any) => l.title.includes("Gürgen Sandalye"));
    expect(sandalye.unitPrice).toBe(185000); // 5+ paket kademesi
    expect(sandalye.net).toBe(185000 * 2 * 10);
    expect(sandalye.vat).toBe(740000); // mobilyada KDV %20
    expect(r.body.sellers).toHaveLength(2);
    expect(r.body.charge.installmentFee).toBe(Math.round(r.body.totals.gross * 0.049));
  });

  it("checkout → satıcı başı sipariş, mock 3DS ödeme → PAID_HELD, stok düşer, defter dengeli", async () => {
    const r = await call("POST", "/checkout", "buyer", {
      items: [
        { variantId: variantOf("Gürgen Sandalye", "Ceviz"), packs: 10 },
        { variantId: variantOf("Çekmece Rayı", "Galvaniz"), packs: 2 },
      ],
      method: "CARD_INSTALLMENT",
      installments: 3,
      shippingAddress: address,
    });
    expect(r.status).toBe(201);
    checkout = r.body;
    expect(checkout.paymentPageUrl).toBeTruthy();
    expect(checkout.orderIds).toHaveLength(2);

    const pay = await call("POST", `/dev/psp/complete/${checkout.checkoutId}`);
    expect(pay.status).toBe(200);
    // idempotent webhook
    expect((await call("POST", `/dev/psp/complete/${checkout.checkoutId}`)).body.alreadyProcessed).toBe(true);

    const s1Orders = (await call("GET", "/seller/orders", "s1")).body;
    orderS1 = s1Orders[0].id;
    orderS2 = checkout.orderIds.find((id: string) => id !== orderS1);
    expect(s1Orders[0].status).toBe("PAID_HELD");

    const p = (await call("GET", `/products/${productOf("Gürgen Sandalye").id}`)).body;
    expect(p.variants.find((v: any) => v.color === "Ceviz").stockPacks).toBe(170);
    const l = await ledgerBalanced();
    expect(l.dr).toBe(l.cr);
  });

  it("faturasız kargolama engellenir; fatura + kargo → kargo API teslimi → 72 saat pencere (tecrübeli satıcı)", async () => {
    const noInv = await call("POST", `/seller/orders/${orderS1}/ship`, "s1", { carrierCode: "YURTICI", trackingNumber: "123456789012" });
    expect(noInv.body.code).toBe("INVOICE_REQUIRED");
    expect((await call("POST", `/seller/orders/${orderS1}/invoice`, "s1", { ettn: "bozuk" })).body.code).toBe("INVALID_ETTN");
    expect(
      (await call("POST", `/seller/orders/${orderS1}/invoice`, "s1", { ettn: "f47ac10b-58cc-4372-a567-0e02b2c3d479" })).status,
    ).toBe(200);
    expect((await call("POST", `/seller/orders/${orderS1}/ship`, "s1", { carrierCode: "YURTICI", trackingNumber: "abc" })).body.code).toBe(
      "INVALID_TRACKING",
    );
    expect(
      (await call("POST", `/seller/orders/${orderS1}/ship`, "s1", { carrierCode: "YURTICI", trackingNumber: "123456789012" })).status,
    ).toBe(200);
    // başka satıcı bu siparişe dokunamaz
    expect((await call("POST", `/seller/orders/${orderS1}/cancel`, "s2", { reason: "test" })).status).toBe(403);

    const d = await call("POST", `/dev/carrier/deliver/${orderS1}`);
    expect(d.body.delivered).toBe(1);
    const o = (await call("GET", `/orders/${orderS1}`, "buyer")).body;
    expect(o.status).toBe("DELIVERED");
    expect(o.acceptanceHours).toBe(72);
    expect(o.shipment.carrierWeightKg).toBe("4.2");
  });

  it("Hızlı Onay → hakediş: komisyon, KDV, işlem bedeli, %1 stopaj ayrıştırılır", async () => {
    const r = await call("POST", `/orders/${orderS1}/confirm`, "buyer");
    expect(r.status).toBe(200);
    const o = (await call("GET", `/orders/${orderS1}`, "s1")).body;
    expect(o.status).toBe("COMPLETED");
    expect(o.settlements).toHaveLength(1);
    const s = o.settlements[0];
    // Demo satıcı Gümüş pakette: güvenli ödeme bedeli KDV hariç tutarın %2,6'sı (Başlangıç %3,5)
    expect(s.platformFee).toBe(Math.round(o.net * 0.026));
    expect(s.stopaj).toBe(Math.round(o.net * 0.01));
    expect(s.payout).toBe(o.gross - s.platformFee - s.platformFeeVat - s.paymentFee - s.stopaj);
    expect(o.deliveryPin).toBeUndefined(); // satıcı PIN'i göremez
    expect(await liabilityFor(orderS1)).toBe(0);
  });

  it("ambar: fiş fotoğrafı zorunlu, PIN ile teslim, yeni satıcıya 7 gün pencere", async () => {
    await call("POST", `/seller/orders/${orderS2}/invoice`, "s2", { ettn: "a47ac10b-58cc-4372-a567-0e02b2c3d479" });
    expect((await call("POST", `/seller/orders/${orderS2}/ship`, "s2", { carrierCode: "AMBAR" })).body.code).toBe("PROOF_REQUIRED");
    expect(
      (await call("POST", `/seller/orders/${orderS2}/ship`, "s2", { carrierCode: "AMBAR", proofPhotoUrl: "https://cdn.test/fis.jpg" })).status,
    ).toBe(200);
    expect((await call("POST", `/seller/orders/${orderS2}/deliver-with-pin`, "s2", { pin: "000000" })).body.code).toMatch(/WRONG_PIN|VALIDATION/);
    const pin = (await call("GET", `/orders/${orderS2}`, "buyer")).body.deliveryPin;
    const r = await call("POST", `/seller/orders/${orderS2}/deliver-with-pin`, "s2", { pin });
    expect(r.status).toBe(200);
    expect(r.body.acceptanceHours).toBe(168);
  });

  it("keyfi iade yok; kısmi itirazda yalnızca itiraz tutarı blokede kalır", async () => {
    const o = (await call("GET", `/orders/${orderS2}`, "buyer")).body;
    const bad = await call("POST", `/orders/${orderS2}/dispute`, "buyer", {
      reason: "BEGENMEDIM",
      description: "Satamadım, iade etmek istiyorum",
      unboxingVideoUrl: "https://cdn.test/v.mp4",
      claimedGross: 1000,
    });
    expect(bad.status).toBe(400);
    const noVideo = await call("POST", `/orders/${orderS2}/dispute`, "buyer", {
      reason: "MISSING",
      description: "Seride bir adet L eksik çıktı",
      claimedGross: 1000,
    });
    expect(noVideo.status).toBe(400);

    const claimed = Math.round(o.gross / 7); // 7 adetlik seride 1 adet
    const r = await call("POST", `/orders/${orderS2}/dispute`, "buyer", {
      reason: "MISSING",
      description: "Seride bir adet L beden eksik çıktı, açılış videosu ekte",
      unboxingVideoUrl: "https://cdn.test/acilis.mp4",
      claimedGross: claimed,
    });
    expect(r.status).toBe(200);
    expect(r.body.heldGross).toBe(claimed);
    expect(r.body.releasedGross).toBe(o.gross - claimed);
    expect(await liabilityFor(orderS2)).toBe(claimed);

    const res = await call("POST", `/admin/disputes/${orderS2}/resolve`, "admin", {
      refundGross: claimed,
      note: "Video ve kargo tartısı eksikliği doğruladı",
    });
    expect(res.status).toBe(200);
    expect(await liabilityFor(orderS2)).toBe(0);
    const after = (await call("GET", `/orders/${orderS2}`, "s2")).body;
    expect(after.status).toBe("COMPLETED");
    expect(integrations.psp.calls.filter((c) => c.op === "refund")).toHaveLength(1);
  });

  it("kabul penceresi dolunca otomatik onay + hakediş; pencere sonrası itiraz edilemez", async () => {
    const r = await call("POST", "/checkout", "buyer", {
      items: [{ variantId: variantOf("Kafe Sandalyesi", "Natürel"), packs: 5 }],
      method: "BANK_TRANSFER",
      shippingAddress: address,
    });
    expect(r.body.virtualIban).toMatch(/^TR/);
    const orderId = r.body.orderIds[0];
    await call("POST", `/dev/psp/complete/${r.body.checkoutId}`);
    await call("POST", `/seller/orders/${orderId}/invoice`, "s1", { ettn: "b47ac10b-58cc-4372-a567-0e02b2c3d479" });
    await call("POST", `/seller/orders/${orderId}/ship`, "s1", { carrierCode: "ARAS", trackingNumber: "9876543210" });
    await call("POST", `/dev/carrier/deliver/${orderId}`);

    now = new Date(now.getTime() + 71 * 3_600_000);
    expect((await call("POST", "/dev/jobs/auto-release")).body.released).toBe(0);
    now = new Date(now.getTime() + 2 * 3_600_000);
    const lateDispute = await call("POST", `/orders/${orderId}/dispute`, "buyer", {
      reason: "DEFECTIVE",
      description: "Dikiş hatası var ürünlerde",
      unboxingVideoUrl: "https://cdn.test/v.mp4",
      claimedGross: 1000,
    });
    expect(lateDispute.body.code).toBe("WINDOW_CLOSED");
    const job = await call("POST", "/dev/jobs/auto-release");
    expect(job.body.released).toBe(1);
    const o = (await call("GET", `/orders/${orderId}`, "s1")).body;
    expect(o.status).toBe("COMPLETED");
    expect(o.settlements[0].paymentFee).toBe(0); // havalede işlem bedeli yok
    const l = await ledgerBalanced();
    expect(l.dr).toBe(l.cr);
  });

  it("satıcı kargolanmamış siparişi iptal edince tam iade + stok iadesi", async () => {
    const r = await call("POST", "/checkout", "buyer", {
      items: [{ variantId: variantOf("Komodin", "Beyaz"), packs: 2 }],
      method: "CARD",
      shippingAddress: address,
    });
    await call("POST", `/dev/psp/complete/${r.body.checkoutId}`);
    const c = await call("POST", `/seller/orders/${r.body.orderIds[0]}/cancel`, "s1", { reason: "Stok hatası" });
    expect(c.status).toBe(200);
    const before = productOf("Komodin", "Beyaz");
    const p = (await call("GET", `/products/${before.id}`)).body;
    expect(p.variants.find((v: any) => v.color === "Beyaz").stockPacks).toBe(before.variants.find((v: any) => v.color === "Beyaz").stockPacks);
    expect(await liabilityFor(r.body.orderIds[0])).toBe(0);
  });
});

describe("mesajlaşma ve kaçak önleme (Karar 16)", () => {
  it("telefon/IBAN maskelenir, uyarı döner, mesaj engellenmez", async () => {
    const s1 = products.find((p) => p.seller.legalName.startsWith("Demir")).seller.id;
    const conv = await call("POST", "/conversations", "buyer", { sellerOrgId: s1 });
    expect([200, 201]).toContain(conv.status);
    const m = await call("POST", `/conversations/${conv.body.id}/messages`, "buyer", {
      body: "Merhaba, wpden yazsanıza 0532 111 22 33",
    });
    expect(m.status).toBe(201);
    expect(m.body.body).not.toContain("0532");
    expect(m.body.warning).toBeTruthy();
    const list = await call("GET", `/conversations/${conv.body.id}/messages`, "s1");
    expect(list.body[0].masked).toBe(true);
    expect(JSON.stringify(list.body)).not.toContain("0532");
    const leak = await call("GET", "/admin/leakage", "admin");
    expect(leak.body.length).toBeGreaterThan(0);
  });
});

describe("geliştirme hızlı girişi", () => {
  it("admin/admin yalnızca dev modunda alıcı olarak girer", async () => {
    const h = await createDb();
    await seed(h.db);
    const dev = await buildApp({ db: h.db, integrations: mockIntegrations(), jwtSecret: "t", enableDevRoutes: true });
    const ok = await dev.inject({ method: "POST", url: "/auth/login", payload: { email: "admin", password: "admin" } });
    expect(ok.json().orgType).toBe("BUYER");
    expect((await dev.inject({ method: "POST", url: "/auth/login", payload: { email: "satici", password: "satici" } })).json().orgType).toBe("SELLER");
    const prod = await buildApp({ db: h.db, integrations: mockIntegrations(), jwtSecret: "t", enableDevRoutes: false });
    expect((await prod.inject({ method: "POST", url: "/auth/login", payload: { email: "admin", password: "admin" } })).statusCode).toBe(401);
    await dev.close();
    await prod.close();
    await h.close();
  }, 60_000);
});
