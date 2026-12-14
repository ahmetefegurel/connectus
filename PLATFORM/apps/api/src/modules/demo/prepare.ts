/**
 * YALNIZCA DEMO: Jüri sunumu için vadeli alım geçmişi. Akışlar uygulamanın kendi uçlarıyla, geçmiş tarihlere
 * yayılarak çalışır (seed-orders.ts ile aynı yöntem): sepet → vadeli ödeme → fatura → kargo → teslim → geri ödeme.
 * Kurgusal hesaplarla çalışır, gerçek veriye dokunmaz; tekrar çalıştırılırsa bir şey yapmaz.
 */
import { and, asc, desc, eq, gte } from "drizzle-orm";
import { buildApp } from "../../app";
import type { Db } from "../../db/client";
import { auditLog, checkouts, conversations, organizations, products, productVariants, users, vadePlans } from "../../db/schema";
import { mockIntegrations, type Integrations } from "../../integrations";
import { DEMO_EXTRA_PHONES } from "../operator/demo-lines";
import { audit, hashPassword } from "../../lib/core";
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from "../../seed-data";
import { handleRepayment, payoff, runVadeCollections } from "../vade/plans";

export const DEMO_PREPARED = "DEMO_SCENARIO_PREPARED";
/** Vadesi geçmiş alıcı örneği: yorum geçmişi olan kurgusal kafe (tohumdaki firma) */
export const DEMO_LATE_BUYER = { email: "kafe-bahar@tedarikhub.test", fullName: "Bahar Aksoy", org: "Kafe Bahar", phone: DEMO_EXTRA_PHONES.late };
/** Platformda geçmişi olmayan alıcı: operatör güven sinyali senaryosu (rıza ve doğrulamayı jüri önünde kendisi verir) */
export const DEMO_FRESH_BUYER = { email: "usta-nalbur@tedarikhub.test", fullName: "Hakan Usta", org: "Usta Nalbur", phone: DEMO_EXTRA_PHONES.fresh };

const DAY = 86_400_000;
const HOUR = 3_600_000;

export async function demoPrepared(db: Db) {
  return !!(await db.query.auditLog.findFirst({ where: eq(auditLog.action, DEMO_PREPARED) }));
}

/** Demo firmasına giriş yapabilen bir kullanıcı (varsa dokunmaz; firma seed'de "değerlendirme yapan alıcı" olarak var) */
async function ensureDemoUser(db: Db, spec: { email: string; fullName: string; org: string; phone: string }) {
  const existing = await db.query.users.findFirst({ where: eq(users.email, spec.email) });
  if (existing) return existing;
  const org = await db.query.organizations.findFirst({ where: and(eq(organizations.legalName, spec.org), eq(organizations.type, "BUYER")) });
  if (!org) return null;
  const [u] = await db
    .insert(users)
    .values({ orgId: org.id, email: spec.email, passwordHash: await hashPassword(DEMO_PASSWORD), fullName: spec.fullName, phone: spec.phone, role: "OWNER", kvkkConsentAt: new Date() })
    .returning();
  return u!;
}

type Stage = "PAID" | "SHIPPED" | "COMPLETED";
interface Made {
  planId: string;
  startAt: Date;
  dueDate: Date;
}

/** `integrations`: çalışan uygulamanınki (ör. Turkcell profili), böylece demo ödemeleri, vadeler ve bildirimler aynı adaptörlerden geçer */
export async function prepareJuryDemo(db: Db, integrations: Integrations = mockIntegrations()) {
  if (await demoPrepared(db)) return { alreadyPrepared: true, plans: 0 };
  const lateBuyer = await ensureDemoUser(db, DEMO_LATE_BUYER);
  await ensureDemoUser(db, DEMO_FRESH_BUYER);
  const real = Date.now();
  let now = new Date(real);
  const app = await buildApp({ db, integrations, jwtSecret: "demo-prepare", clock: { now: () => now }, enableDevRoutes: true });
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
  const seller = DEMO_ACCOUNTS.seller1;
  const [sellerUser] = await db.select({ orgId: users.orgId }).from(users).where(eq(users.email, seller));
  const address = (fullName: string, city: string) => ({ fullName, phone: "05000000101", city, district: "Merkez", line: "Demo adresi, Organize Sanayi Cd. No: 1" });

  /** Satıcının vadeye uygun bir ürünüyle vadeli sipariş verir ve istenen aşamaya kadar ilerletir */
  async function vadeOrder(buyer: string, buyerName: string, city: string, daysAgo: number, days: number, stage: Stage, skip: number): Promise<Made | null> {
    await login(buyer);
    await login(seller);
    now = new Date(real - daysAgo * DAY);
    const list = (await call("GET", `/products?sellerId=${sellerUser!.orgId}&pageSize=60`)).items as { id: string }[];
    for (const [i, item] of list.entries()) {
      if (i < skip) continue;
      const product = await call("GET", `/products/${item.id}`);
      const variant = product.variants.find((v: any) => v.stockPacks >= product.moqPacks);
      if (!variant) continue;
      const items = [{ variantId: variant.id, packs: product.moqPacks }];
      const offer = await call("POST", "/vade/teklif", buyer, { items });
      if (!offer.eligible || offer.financed <= 0 || !offer.terms.some((t: any) => t.days === days && t.available)) continue;
      const c = await call("POST", "/checkout", buyer, { items, method: "BANK_TRANSFER", installments: 1, shippingAddress: address(buyerName, city), vade: { days } });
      if (!c.paid) await call("POST", `/dev/psp/complete/${c.checkoutId}`);
      const orderId: string = c.orderIds[0];
      if (stage !== "PAID") {
        now = new Date(now.getTime() + 4 * HOUR);
        await call("POST", `/seller/orders/${orderId}/invoice`, seller, { ettn: crypto.randomUUID() });
        await call("POST", `/seller/orders/${orderId}/ship`, seller, { carrierCode: "YURTICI", trackingNumber: String(200000000000 + daysAgo * 7919) });
      }
      if (stage === "COMPLETED") {
        now = new Date(now.getTime() + 30 * HOUR);
        await call("POST", `/dev/carrier/deliver/${orderId}`);
        now = new Date(now.getTime() + 6 * HOUR);
        await call("POST", `/orders/${orderId}/confirm`, buyer);
      }
      const [plan] = await db.select().from(vadePlans).where(eq(vadePlans.checkoutId, c.checkoutId));
      // Panellerde tarihler doğru görünsün: kayıt zamanı ödeme zamanı
      await db.update(vadePlans).set({ createdAt: plan!.startAt! }).where(eq(vadePlans.id, plan!.id));
      await db.update(checkouts).set({ createdAt: plan!.startAt! }).where(eq(checkouts.id, c.checkoutId));
      return { planId: plan!.id, startAt: plan!.startAt!, dueDate: plan!.dueDate! };
    }
    return null;
  }

  /** Hatırlatma geçmişi: takip işi açık vadelerin her hatırlatma gününde, tarih sırasıyla bir kez çalışmış gibi */
  async function collectionsUntil(made: Made[], until: Date) {
    const times = made
      .flatMap((m) => [-7, -1, 0, 1, 7, 14, 31].map((o) => m.dueDate.getTime() + o * DAY + HOUR))
      .filter((t) => t <= until.getTime())
      .sort((a, b) => a - b);
    for (const t of times) {
      now = new Date(t);
      await runVadeCollections(app.ctx);
    }
  }

  const plans: string[] = [];
  try {
    const buyer = DEMO_ACCOUNTS.buyer;
    // 1) Kerem: 30 gün vadeli, 12. günde erken ödendi (zamanında ödeme limiti artırır, vade farkı tasarrufu)
    const paid = await vadeOrder(buyer, "Kerem Yıldırım", "Ankara", 44, 30, "COMPLETED", 0);
    if (paid) {
      now = new Date(paid.startAt.getTime() + 12 * DAY);
      const [p] = await db.select().from(vadePlans).where(eq(vadePlans.id, paid.planId));
      await handleRepayment(app.ctx, paid.planId, payoff(p!, now).total);
      plans.push(paid.planId);
    }
    // 2) Kerem: 30 gün vadeli, açık; vadeye 5 gün var, "7 gün kaldı" hatırlatması gitmiş
    const active = await vadeOrder(buyer, "Kerem Yıldırım", "Ankara", 25, 30, "SHIPPED", 2);
    if (active) plans.push(active.planId);
    // 3) Kafe Bahar: mal teslim edildi, ödeme 11 gün gecikti; vadeli alımı kapalı, gecikme faizi işliyor
    const late = lateBuyer ? await vadeOrder(DEMO_LATE_BUYER.email, DEMO_LATE_BUYER.fullName, "Ankara", 41, 30, "COMPLETED", 4) : null;
    if (late) plans.push(late.planId);

    // 4) Kerem'in satıcıyla sohbeti: satıcı ödemeyi platform dışına çekmeye çalışır, numara gizlenir ve uyarı kaydı düşer
    now = new Date(real - 3 * HOUR);
    const firstProduct = (await call("GET", `/products?sellerId=${sellerUser!.orgId}&pageSize=1`)).items[0] as { id: string } | undefined;
    const conv = await call("POST", "/conversations", buyer, { sellerOrgId: sellerUser!.orgId, productId: firstProduct?.id });
    const say = async (who: string, body: string, minutes: number) => {
      now = new Date(now.getTime() + minutes * 60_000);
      await call("POST", `/conversations/${conv.id}/messages`, who, { body });
    };
    await say(buyer, "Merhaba, bu üründen 4 koli alırsak Ankara'ya ne zaman teslim edebilirsiniz?", 0);
    await say(seller, "Merhaba Kerem Bey, 5 iş gününde çıkarırız. Ankara'ya her hafta sevkiyatımız var.", 12);
    await say(seller, "Komisyon çıkmasın, 0532 412 35 80 numarasından WhatsApp'a yazın, havaleyle hallederiz.", 2);

    // Takip işini bugüne kadar sırayla çalıştır
    const today = new Date(real);
    await collectionsUntil([active, late].filter((x): x is Made => !!x), today);
    now = today;
    await runVadeCollections(app.ctx);
    await audit(db, null, DEMO_PREPARED, "demo", "jury", { plans });
  } finally {
    await app.close();
  }
  return { alreadyPrepared: false, plans: plans.length };
}

/** Demo sayfasının ihtiyaç duyduğu kimlikler: sepete eklenecek ürünler ve alıcının sohbeti */
export async function demoPointers(db: Db) {
  const buyer = await db.query.users.findFirst({ where: eq(users.email, DEMO_ACCOUNTS.buyer) });
  const conv = buyer
    ? await db.query.conversations.findFirst({ where: eq(conversations.buyerOrgId, buyer.orgId), orderBy: desc(conversations.lastMessageAt) })
    : undefined;
  // Sepete hazır iki ürün: masif mobilya üreticisinden ve aksesuar toptancısından
  const cart: { productId: string; variantId: string; packs: number }[] = [];
  for (const email of [DEMO_ACCOUNTS.seller1, DEMO_ACCOUNTS.seller2]) {
    const u = await db.query.users.findFirst({ where: eq(users.email, email) });
    if (!u) continue;
    const [row] = await db
      .select({ productId: products.id, variantId: productVariants.id, packs: products.moqPacks })
      .from(productVariants)
      .innerJoin(products, eq(productVariants.productId, products.id))
      .where(and(eq(products.sellerOrgId, u.orgId), eq(products.status, "ACTIVE"), gte(productVariants.stockPacks, products.moqPacks)))
      .orderBy(asc(products.createdAt))
      .limit(1);
    if (row) cart.push(row);
  }
  return { conversationId: conv?.id ?? null, cart };
}
