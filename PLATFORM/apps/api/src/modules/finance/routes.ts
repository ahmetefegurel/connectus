import {
  acceptanceWindowHours,
  computeSettlement,
  DEFAULT_HOLD_POLICY,
  ORDER_STATUSES,
  type OrderStatus,
} from "@tedarikhub/shared";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth, requireOrgType } from "../../app";
import {
  checkouts,
  orderItems,
  orders,
  organizations,
  priceTiers,
  products,
  productVariants,
  refunds,
  settlements,
  users,
} from "../../db/schema";
import { notFound } from "../../lib/core";

/**
 * Hesap panelleri (Hesabım / Satıcı Merkezi) için salt okunur finans ve özet uçları.
 * Tüm tutarlar kuruş. Kaynak: orders, settlements, refunds, checkouts (defterle aynı olaylar).
 */

/** Teslim onayı bekleyen (PSP blokesinde) sayılan durumlar */
const HELD: OrderStatus[] = ["PAID_HELD", "SHIPPED", "DELIVERED", "DISPUTED"];
const DAY = 86_400_000;
const STALE_PRICE_DAYS = 30;
const LOW_STOCK_PACKS = 3;

const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export function maskIban(iban: string | null | undefined): string | null {
  if (!iban) return null;
  const s = iban.replace(/\s+/g, "");
  return `${s.slice(0, 4)} **** **** **** **** ${s.slice(-6, -2)} ${s.slice(-2)}`;
}

export function maskTaxId(taxId: string): string {
  if (taxId.length <= 4) return "****";
  return `${taxId.slice(0, 2)}${"*".repeat(taxId.length - 4)}${taxId.slice(-2)}`;
}

/** İstanbul (UTC+3, yaz saati yok) takvim ayının başlangıcı */
function istanbulMonthStart(now: Date): Date {
  const local = new Date(now.getTime() + 3 * 3_600_000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - 3 * 3_600_000);
}

function istanbulDayKey(d: Date): string {
  return new Date(d.getTime() + 3 * 3_600_000).toISOString().slice(0, 10);
}

const sum = <T>(rows: T[], f: (r: T) => number) => rows.reduce((s, r) => s + f(r), 0);

function paginate<T>(items: T[], page: number, pageSize: number) {
  return { items: items.slice((page - 1) * pageSize, page * pageSize), total: items.length, page, pageSize };
}

export async function financeRoutes(app: FastifyInstance) {
  const { db, clock, feeConfig } = app.ctx;

  /** Siparişlere ait hakediş ve iade satırları (sipariş başı toplamlarıyla) */
  async function moneyFor(orderIds: string[]) {
    const [settles, refs] = orderIds.length
      ? await Promise.all([
          db.select().from(settlements).where(inArray(settlements.orderId, orderIds)),
          db.select().from(refunds).where(inArray(refunds.orderId, orderIds)),
        ])
      : [[], []];
    const releasedGross = new Map<string, number>();
    const refunded = new Map<string, number>();
    for (const s of settles) releasedGross.set(s.orderId, (releasedGross.get(s.orderId) ?? 0) + s.goodsGross);
    for (const r of refs) refunded.set(r.orderId, (refunded.get(r.orderId) ?? 0) + r.amount);
    /** Siparişte hâlâ blokede duran tutar */
    const heldOf = (o: { id: string; gross: number; status: OrderStatus }) =>
      HELD.includes(o.status) ? Math.max(0, o.gross - (releasedGross.get(o.id) ?? 0) - (refunded.get(o.id) ?? 0)) : 0;
    return { settles, refs, heldOf };
  }

  // ───────────────────────── Satıcı ─────────────────────────
  app.get("/finance/seller/summary", { preHandler: requireOrgType("SELLER") }, async (req) => {
    const orgId = req.user.orgId;
    const now = clock.now();
    const org = await db.query.organizations.findFirst({ where: eq(organizations.id, orgId) });
    if (!org) throw notFound("Firma");
    const rows = await db.select().from(orders).where(eq(orders.sellerOrgId, orgId));
    const { settles, refs, heldOf } = await moneyFor(rows.map((o) => o.id));

    const monthStart = istanbulMonthStart(now);
    const paidThisMonth = rows.filter((o) => o.paidAt && o.paidAt >= monthStart && o.status !== "CANCELLED");
    const feeRate = org.platformFeeRateOverride ?? feeConfig.platformFeeRate;

    const nextReleaseEstimates = rows
      .filter((o) => o.status === "DELIVERED" && o.autoAcceptAt && o.autoAcceptAt > now)
      .sort((a, b) => a.autoAcceptAt!.getTime() - b.autoAcceptAt!.getTime())
      .map((o) => {
        const amount = heldOf(o);
        const ratio = o.gross > 0 ? amount / o.gross : 0;
        const est = computeSettlement(
          { gross: amount, net: Math.round(o.net * ratio) },
          o.method,
          feeConfig,
          org.platformFeeRateOverride ?? undefined,
        );
        return { orderId: o.id, orderNo: o.orderNo, amount, estimatedPayout: est.payout, eta: o.autoAcceptAt! };
      });

    const holdHours = acceptanceWindowHours(org.completedOrderCount);
    const nextTier = [...DEFAULT_HOLD_POLICY]
      .sort((a, b) => a.minCompletedOrders - b.minCompletedOrders)
      .find((t) => t.minCompletedOrders > org.completedOrderCount);

    return {
      pendingInEscrow: sum(rows, heldOf),
      pendingOrderCount: rows.filter((o) => heldOf(o) > 0).length,
      releasedToDate: sum(settles, (s) => s.payout),
      releasedGrossToDate: sum(settles, (s) => s.goodsGross),
      refundedToDate: sum(refs, (r) => r.amount),
      thisMonthGross: sum(paidThisMonth, (o) => o.gross),
      thisMonthOrders: paidThisMonth.length,
      feesBreakdown: {
        platformFee: sum(settles, (s) => s.platformFee),
        platformFeeVat: sum(settles, (s) => s.platformFeeVat),
        paymentFee: sum(settles, (s) => s.paymentFee),
        stopaj: sum(settles, (s) => s.stopaj),
      },
      feeRates: {
        platformFeeRate: feeRate,
        platformFeeVatRate: feeConfig.platformFeeVatRate,
        cardFeeRate: feeConfig.cardFeeRate,
        stopajRate: feeConfig.stopajRate,
        stopajBase: feeConfig.stopajBase,
        promotional: org.platformFeeRateOverride !== null,
      },
      nextReleaseEstimates,
      holdPolicy: {
        completedOrders: org.completedOrderCount,
        holdHours,
        tiers: DEFAULT_HOLD_POLICY,
        nextTier: nextTier
          ? { ...nextTier, ordersRemaining: nextTier.minCompletedOrders - org.completedOrderCount }
          : null,
      },
      iban: maskIban(org.iban),
      payoutAccountVerified: Boolean(org.pspSubMerchantKey) && org.verificationStatus === "VERIFIED",
      verificationStatus: org.verificationStatus,
    };
  });

  app.get("/finance/seller/transactions", { preHandler: requireOrgType("SELLER") }, async (req) => {
    const q = pageQuery.parse(req.query);
    const rows = await db
      .select({ id: orders.id, orderNo: orders.orderNo, method: orders.method })
      .from(orders)
      .where(eq(orders.sellerOrgId, req.user.orgId));
    const byId = new Map(rows.map((o) => [o.id, o]));
    const { settles, refs } = await moneyFor(rows.map((o) => o.id));
    const items = [
      ...settles.map((s) => ({
        id: s.id,
        type: "SETTLEMENT" as const,
        kind: s.kind,
        orderId: s.orderId,
        orderNo: byId.get(s.orderId)!.orderNo,
        method: byId.get(s.orderId)!.method,
        createdAt: s.createdAt,
        goodsGross: s.goodsGross,
        goodsNet: s.goodsNet,
        platformFee: s.platformFee,
        platformFeeVat: s.platformFeeVat,
        paymentFee: s.paymentFee,
        stopaj: s.stopaj,
        payout: s.payout,
        amount: s.payout,
        reason: null as string | null,
        ref: s.pspReleaseRef,
      })),
      ...refs.map((r) => ({
        id: r.id,
        type: "REFUND" as const,
        kind: "REFUND",
        orderId: r.orderId,
        orderNo: byId.get(r.orderId)!.orderNo,
        method: byId.get(r.orderId)!.method,
        createdAt: r.createdAt,
        goodsGross: r.amount,
        goodsNet: null,
        platformFee: 0,
        platformFeeVat: 0,
        paymentFee: 0,
        stopaj: 0,
        payout: 0,
        amount: r.amount,
        reason: r.reason as string | null,
        ref: r.pspRefundRef,
      })),
    ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return paginate(items, q.page, q.pageSize);
  });

  // ───────────────────────── Alıcı ─────────────────────────
  app.get("/finance/buyer/summary", { preHandler: requireOrgType("BUYER") }, async (req) => {
    const orgId = req.user.orgId;
    const [rows, cos] = await Promise.all([
      db.select().from(orders).where(eq(orders.buyerOrgId, orgId)),
      db.select().from(checkouts).where(eq(checkouts.buyerOrgId, orgId)),
    ]);
    const { refs, heldOf } = await moneyFor(rows.map((o) => o.id));
    const paid = cos.filter((c) => c.status === "PAID");
    const totalPaid = sum(paid, (c) => c.total);
    const refunded = sum(refs, (r) => r.amount);
    const ordersByStatus = Object.fromEntries(ORDER_STATUSES.map((s) => [s, 0])) as Record<OrderStatus, number>;
    for (const o of rows) ordersByStatus[o.status]++;
    return {
      totalSpent: totalPaid - refunded,
      totalPaid,
      installmentFeesPaid: sum(paid, (c) => c.installmentFee),
      inEscrow: sum(rows, heldOf),
      refunded,
      installmentUsage: paid.filter((c) => c.method === "CARD_INSTALLMENT").length,
      paymentCount: paid.length,
      activeOrders: rows.filter((o) => HELD.includes(o.status)).length,
      ordersByStatus,
      awaitingAcceptance: rows
        .filter((o) => o.status === "DELIVERED")
        .map((o) => ({ orderId: o.id, orderNo: o.orderNo, gross: o.gross, autoAcceptAt: o.autoAcceptAt })),
    };
  });

  app.get("/finance/buyer/transactions", { preHandler: requireOrgType("BUYER") }, async (req) => {
    const q = pageQuery.parse(req.query);
    const orgId = req.user.orgId;
    const [rows, cos] = await Promise.all([
      db
        .select({ id: orders.id, orderNo: orders.orderNo, checkoutId: orders.checkoutId })
        .from(orders)
        .where(eq(orders.buyerOrgId, orgId)),
      db.select().from(checkouts).where(eq(checkouts.buyerOrgId, orgId)),
    ]);
    const { refs } = await moneyFor(rows.map((o) => o.id));
    const orderNo = new Map(rows.map((o) => [o.id, o.orderNo]));
    const items = [
      ...cos.map((c) => ({
        id: c.id,
        type: "PAYMENT" as const,
        status: c.status as string,
        createdAt: c.paidAt ?? c.createdAt,
        method: c.method as string | null,
        installments: c.installments,
        goodsGross: c.goodsGross,
        installmentFee: c.installmentFee,
        amount: c.total,
        orderNos: rows.filter((o) => o.checkoutId === c.id).map((o) => o.orderNo),
        orderId: null as string | null,
        reason: null as string | null,
      })),
      ...refs.map((r) => ({
        id: r.id,
        type: "REFUND" as const,
        status: "REFUNDED",
        createdAt: r.createdAt,
        method: null,
        installments: 1,
        goodsGross: r.amount,
        installmentFee: 0,
        amount: r.amount,
        orderNos: [orderNo.get(r.orderId)!],
        orderId: r.orderId as string | null,
        reason: r.reason as string | null,
      })),
    ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return paginate(items, q.page, q.pageSize);
  });

  // ───────────────────────── Satıcı paneli özeti ─────────────────────────
  app.get("/dashboard/seller/stats", { preHandler: requireOrgType("SELLER") }, async (req) => {
    const orgId = req.user.orgId;
    const now = clock.now();
    const since = new Date(now.getTime() - 30 * DAY);
    const prevSince = new Date(now.getTime() - 60 * DAY);

    const [all, prods] = await Promise.all([
      db.select().from(orders).where(eq(orders.sellerOrgId, orgId)).orderBy(desc(orders.createdAt)),
      db.select().from(products).where(eq(products.sellerOrgId, orgId)),
    ]);
    const real = all.filter((o) => o.status !== "PENDING_PAYMENT" && o.status !== "CANCELLED");
    const last30 = real.filter((o) => o.createdAt >= since);
    const prev30 = real.filter((o) => o.createdAt >= prevSince && o.createdAt < since);

    const daily = new Map<string, { date: string; orders: number; gross: number }>();
    for (let i = 29; i >= 0; i--) {
      const key = istanbulDayKey(new Date(now.getTime() - i * DAY));
      daily.set(key, { date: key, orders: 0, gross: 0 });
    }
    for (const o of last30) {
      const d = daily.get(istanbulDayKey(o.createdAt));
      if (d) {
        d.orders++;
        d.gross += o.gross;
      }
    }

    const last30Ids = last30.map((o) => o.id);
    const items = last30Ids.length
      ? await db
          .select({
            productId: orderItems.productId,
            title: orderItems.titleSnapshot,
            orderId: orderItems.orderId,
            packs: orderItems.packs,
            gross: orderItems.gross,
          })
          .from(orderItems)
          .where(inArray(orderItems.orderId, last30Ids))
      : [];
    const top = new Map<string, { productId: string; title: string; packs: number; gross: number; orders: Set<string> }>();
    for (const it of items) {
      const t = top.get(it.productId) ?? { productId: it.productId, title: it.title, packs: 0, gross: 0, orders: new Set() };
      t.packs += it.packs;
      t.gross += it.gross;
      t.orders.add(it.orderId);
      top.set(it.productId, t);
    }
    const topProducts = [...top.values()]
      .sort((a, b) => b.gross - a.gross)
      .slice(0, 8)
      .map(({ orders: os, ...rest }) => ({ ...rest, orders: os.size }));

    const active = prods.filter((p) => p.status === "ACTIVE");
    const activeIds = active.map((p) => p.id);
    const [variants, tiers] = activeIds.length
      ? await Promise.all([
          db.select().from(productVariants).where(inArray(productVariants.productId, activeIds)),
          db.select().from(priceTiers).where(inArray(priceTiers.productId, activeIds)),
        ])
      : [[], []];
    const titleOf = new Map(prods.map((p) => [p.id, p.title]));
    const lowStock = variants
      .filter((v) => v.stockPacks <= LOW_STOCK_PACKS)
      .sort((a, b) => a.stockPacks - b.stockPacks)
      .map((v) => ({ productId: v.productId, title: titleOf.get(v.productId)!, variantId: v.id, color: v.color, stockPacks: v.stockPacks }));
    const staleBefore = new Date(now.getTime() - STALE_PRICE_DAYS * DAY);

    const brief = (o: (typeof all)[number]) => ({ orderId: o.id, orderNo: o.orderNo, gross: o.gross, createdAt: o.createdAt, status: o.status });
    const invoiceNeeded = all.filter((o) => HELD.includes(o.status) && !o.invoiceEttn);
    const shipNeeded = all.filter((o) => o.status === "PAID_HELD");
    const disputes = all.filter((o) => o.status === "DISPUTED");

    return {
      last30Days: {
        orders: last30.length,
        gross: sum(last30, (o) => o.gross),
        avgOrderValue: last30.length ? Math.round(sum(last30, (o) => o.gross) / last30.length) : 0,
        completed: last30.filter((o) => o.status === "COMPLETED").length,
        daily: [...daily.values()],
      },
      previous30Days: { orders: prev30.length, gross: sum(prev30, (o) => o.gross) },
      topProducts,
      products: {
        total: prods.length,
        active: active.length,
        draft: prods.filter((p) => p.status === "DRAFT").length,
        passive: prods.filter((p) => p.status === "PASSIVE").length,
        stalePrices: active.filter((p) => p.priceConfirmedAt < staleBefore).length,
        withoutTiers: active.filter((p) => !tiers.some((t) => t.productId === p.id)).length,
      },
      lowStock,
      actions: {
        invoiceNeeded: invoiceNeeded.length,
        shipNeeded: shipNeeded.length,
        disputes: disputes.length,
        orders: {
          invoiceNeeded: invoiceNeeded.slice(0, 10).map(brief),
          shipNeeded: shipNeeded.slice(0, 10).map(brief),
          disputes: disputes.slice(0, 10).map(brief),
        },
      },
    };
  });

  // ───────────────────────── e-Fatura / e-Arşiv listesi ─────────────────────────
  app.get("/finance/invoices", { preHandler: requireOrgType("BUYER", "SELLER") }, async (req) => {
    const side = req.user.orgType === "BUYER" ? orders.buyerOrgId : orders.sellerOrgId;
    const rows = await db
      .select()
      .from(orders)
      .where(and(eq(side, req.user.orgId), isNotNull(orders.invoiceEttn)))
      .orderBy(desc(orders.createdAt));
    const cpIds = [...new Set(rows.map((o) => (req.user.orgType === "BUYER" ? o.sellerOrgId : o.buyerOrgId)))];
    const orgs = cpIds.length
      ? await db
          .select({ id: organizations.id, legalName: organizations.legalName, eInvoiceProvider: organizations.eInvoiceProvider })
          .from(organizations)
          .where(inArray(organizations.id, cpIds))
      : [];
    return rows.map((o) => {
      const cp = orgs.find((x) => x.id === (req.user.orgType === "BUYER" ? o.sellerOrgId : o.buyerOrgId));
      return {
        orderId: o.id,
        orderNo: o.orderNo,
        status: o.status,
        ettn: o.invoiceEttn!,
        url: o.invoiceUrl,
        net: o.net,
        vat: o.vat,
        gross: o.gross,
        createdAt: o.createdAt,
        counterpart: cp ? { id: cp.id, legalName: cp.legalName } : null,
        provider: req.user.orgType === "BUYER" ? (cp?.eInvoiceProvider ?? null) : null,
      };
    });
  });

  // ───────────────────────── Firma profili (maskeli) ─────────────────────────
  app.get("/account/profile", { preHandler: requireAuth }, async (req) => {
    const [org, user] = await Promise.all([
      db.query.organizations.findFirst({ where: eq(organizations.id, req.user.orgId) }),
      db.query.users.findFirst({ where: eq(users.id, req.user.userId) }),
    ]);
    if (!org || !user) throw notFound("Firma");
    return {
      user: { fullName: user.fullName, email: user.email, phone: user.phone, role: user.role },
      org: {
        id: org.id,
        type: org.type,
        legalName: org.legalName,
        taxIdType: org.taxIdType,
        taxIdMasked: maskTaxId(org.taxId),
        taxOffice: org.taxOffice,
        mersisNo: org.mersisNo,
        city: org.city,
        district: org.district,
        address: org.address,
        sellerKind: org.sellerKind,
        manufacturerBadge: org.manufacturerBadge,
        eInvoiceProvider: org.eInvoiceProvider,
        ibanMasked: maskIban(org.iban),
        hasPspAccount: Boolean(org.pspSubMerchantKey),
        completedOrderCount: org.completedOrderCount,
        verificationStatus: org.verificationStatus,
        verificationMethod: org.verificationMethod,
        verifiedAt: org.verifiedAt,
        rejectionReason: org.rejectionReason,
        memberSince: org.createdAt,
      },
    };
  });
}

