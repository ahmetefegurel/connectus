import { eq, inArray } from "drizzle-orm";
import { buildApp } from "./app";
import type { Db } from "./db/client";
import { checkouts, orders, settlements, users } from "./db/schema";
import { mockIntegrations, type Integrations } from "./integrations";
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from "./seed-data";

/**
 * YALNIZCA DEMO: Boş panel göstermemek için gerçek sipariş akışını (ödeme → fatura → kargo → teslim → onay)
 * geçmiş tarihlere yayarak çalıştırır. Tutarlar, hakediş ve defter kayıtları uygulamanın kendi servisleriyle oluşur.
 */
type Step = "PAID" | "SHIPPED" | "DELIVERED" | "COMPLETED" | "DISPUTED";
interface Plan {
  seller: string; // satıcı e-postası
  q: string; // ürün başlığında geçen kelime
  packs: number;
  daysAgo: number;
  to: Step;
  method?: "CARD" | "CARD_INSTALLMENT" | "BANK_TRANSFER";
  review?: [number, number, number, string, string?];
}

const S1 = DEMO_ACCOUNTS.seller1;
const S2 = DEMO_ACCOUNTS.seller2;
const PLANS: Plan[] = [
  { seller: S1, q: "Gürgen Sandalye", packs: 30, daysAgo: 29, to: "COMPLETED", method: "CARD_INSTALLMENT", review: [5, 5, 4, "Döşeme ve vernik kalitesi numuneyle aynı, otel restoranına kuruldu.", "Teşekkürler Kerem Bey, yeni kumaş kartelamız önümüzdeki hafta hazır."] },
  { seller: S2, q: "Menteşe", packs: 8, daysAgo: 26, to: "COMPLETED", method: "BANK_TRANSFER", review: [4, 5, 5, "Hızlı kargo, kutular düzgün."] },
  { seller: S1, q: "Yemek Masası", packs: 6, daysAgo: 23, to: "COMPLETED", method: "CARD", review: [5, 4, 5, "Masif meşe tabla çok kaliteli, müşterilerimiz memnun."] },
  { seller: S1, q: "Komodin", packs: 10, daysAgo: 19, to: "COMPLETED", method: "CARD_INSTALLMENT" },
  { seller: "istanbul-kilit@tedarikhub.test", q: "", packs: 4, daysAgo: 16, to: "COMPLETED", method: "CARD" },
  { seller: S1, q: "Gürgen Sandalye", packs: 25, daysAgo: 13, to: "COMPLETED", method: "BANK_TRANSFER" },
  { seller: "konya-baglanti@tedarikhub.test", q: "Sunta", packs: 20, daysAgo: 11, to: "COMPLETED", method: "CARD" },
  { seller: S1, q: "Kafe Sandalyesi", packs: 20, daysAgo: 8, to: "COMPLETED", method: "CARD_INSTALLMENT" },
  { seller: S2, q: "Ray", packs: 6, daysAgo: 6, to: "DISPUTED", method: "CARD" },
  { seller: S1, q: "Gardırop", packs: 4, daysAgo: 1.6, to: "DELIVERED", method: "CARD_INSTALLMENT" },
  { seller: S1, q: "Gürgen Sandalye", packs: 15, daysAgo: 1, to: "SHIPPED", method: "CARD" },
  { seller: S1, q: "Kafe Sandalyesi", packs: 16, daysAgo: 0.3, to: "PAID", method: "BANK_TRANSFER" },
];

const address = { fullName: "Kerem Yıldırım", phone: "05321234567", city: "Ankara", district: "Çankaya", line: "Kızılay Atatürk Bulvarı No:112" };
const HOUR = 3_600_000;

export async function seedDemoOrders(db: Db, integrations: Integrations = mockIntegrations()) {
  const real = Date.now();
  let now = new Date(real);
  const app = await buildApp({ db, integrations, jwtSecret: "seed-orders", clock: { now: () => now }, enableDevRoutes: true });
  const tokens = new Map<string, string>();
  const call = async (method: "GET" | "POST", url: string, who?: string, payload?: unknown) => {
    const res = await app.inject({ method, url, payload: payload as object | undefined, headers: who ? { authorization: `Bearer ${tokens.get(who)}` } : {} });
    const body = res.json() as any;
    if (res.statusCode >= 400) throw new Error(`${method} ${url} → ${res.statusCode} ${body?.message ?? ""}`);
    return body;
  };
  const login = async (email: string) => {
    if (!tokens.has(email)) tokens.set(email, (await call("POST", "/auth/login", undefined, { email, password: DEMO_PASSWORD })).token);
  };

  const buyer = DEMO_ACCOUNTS.buyer;
  await login(buyer);
  const created: string[] = [];
  let made = 0;
  try {
    for (const [i, p] of PLANS.entries()) {
      const [sellerUser] = await db.select({ orgId: users.orgId }).from(users).where(eq(users.email, p.seller));
      if (!sellerUser) continue;
      await login(p.seller);
      const list = (await call("GET", `/products?sellerId=${sellerUser.orgId}&pageSize=60${p.q ? `&q=${encodeURIComponent(p.q)}` : ""}`)).items;
      if (!list.length) continue;
      const product = await call("GET", `/products/${list[i % list.length].id}`);
      const packs = Math.max(product.moqPacks, p.packs);
      const variant = product.variants.find((v: any) => v.stockPacks >= packs);
      if (!variant) continue;

      now = new Date(real - p.daysAgo * 24 * HOUR);
      const c = await call("POST", "/checkout", buyer, {
        items: [{ variantId: variant.id, packs }],
        method: p.method ?? "CARD",
        installments: p.method === "CARD_INSTALLMENT" ? 3 : 1,
        shippingAddress: address,
      });
      await call("POST", `/dev/psp/complete/${c.checkoutId}`);
      const orderId: string = c.orderIds[0];
      created.push(orderId);
      made++;
      if (p.to === "PAID") continue;

      now = new Date(now.getTime() + 3 * HOUR);
      const ettn = crypto.randomUUID();
      await call("POST", `/seller/orders/${orderId}/invoice`, p.seller, { ettn });
      await call("POST", `/seller/orders/${orderId}/ship`, p.seller, { carrierCode: "YURTICI", trackingNumber: String(100000000000 + i * 7919) });
      if (p.to === "SHIPPED") continue;

      now = new Date(now.getTime() + 30 * HOUR);
      await call("POST", `/dev/carrier/deliver/${orderId}`);
      if (p.to === "DELIVERED") continue;

      now = new Date(now.getTime() + 5 * HOUR);
      if (p.to === "DISPUTED") {
        const o = await call("GET", `/orders/${orderId}`, buyer);
        await call("POST", `/orders/${orderId}/dispute`, buyer, {
          reason: "MISSING",
          description: "Koli açılışında 2 seri eksik çıktı, açılış videosu ektedir.",
          unboxingVideoUrl: "https://example.com/acilis-videosu.mp4",
          claimedGross: Math.round(o.gross / 6),
        });
        continue;
      }
      await call("POST", `/orders/${orderId}/confirm`, buyer);
      if (p.review) {
        now = new Date(now.getTime() + 20 * HOUR);
        const [ratingQuality, ratingService, ratingDelivery, comment, reply] = p.review;
        const r = await call("POST", `/orders/${orderId}/review`, buyer, { ratingQuality, ratingService, ratingDelivery, comment });
        if (reply) await call("POST", `/reviews/${r.id}/reply`, p.seller, { reply });
      }
    }
  } finally {
    await app.close();
  }

  // Panellerde tarihler doğru görünsün: kayıt zamanını ödeme zamanına çek
  if (created.length) {
    const rows = await db.select({ id: orders.id, paidAt: orders.paidAt, completedAt: orders.completedAt, checkoutId: orders.checkoutId }).from(orders).where(inArray(orders.id, created));
    for (const r of rows) {
      if (!r.paidAt) continue;
      await db.update(orders).set({ createdAt: r.paidAt }).where(eq(orders.id, r.id));
      if (r.completedAt) await db.update(settlements).set({ createdAt: r.completedAt }).where(eq(settlements.orderId, r.id));
      if (r.checkoutId) await db.update(checkouts).set({ createdAt: r.paidAt }).where(eq(checkouts.id, r.checkoutId));
    }
  }
  return { orders: made };
}
