import {
  annualTax,
  companyBreakEven,
  computeSettlement,
  CORPORATE_TAX_BPS,
  DIVIDEND_WITHHOLDING_BPS,
  INCOME_TAX_YEAR,
  incomeTax,
  marginalRateBps,
  planFor,
  type TaxType,
} from "@tedarikhub/shared";
import { and, eq, gte, inArray, isNotNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireOrgType } from "../../app";
import { checkouts, orderItems, orders, organizations, products, refunds, settlements } from "../../db/schema";

const DAY = 86_400_000;
/** Maliyeti girilmemiş ürün için varsayılan maliyet oranı (satış fiyatının yüzdesi) */
const DEFAULT_COST_RATIO = 0.72;
export const DEFAULT_FINANCE = { monthlyOpex: 0, logisticsBps: 250, monthlyDepreciation: 0, taxType: "SAHIS" as TaxType };

const REAL = ["PAID_HELD", "SHIPPED", "DELIVERED", "COMPLETED", "DISPUTED"] as const;

/**
 * Satıcı gelir tablosu (kâr/zarar) ve vergi asistanı.
 * Net satış → SMM → brüt kâr → faaliyet giderleri → FAVÖK → amortisman → FVÖK → vergi → net kâr.
 */
export async function pnlRoutes(app: FastifyInstance) {
  const { db, clock } = app.ctx;

  app.get("/dashboard/seller/pnl", { preHandler: requireOrgType("SELLER") }, async (req) => {
    const { days } = z.object({ days: z.coerce.number().int().min(7).max(365).default(30) }).parse(req.query);
    const orgId = req.user.orgId;
    const now = clock.now();
    const since = new Date(now.getTime() - days * DAY);
    const org = (await db.query.organizations.findFirst({ where: eq(organizations.id, orgId) }))!;
    const fin = { ...DEFAULT_FINANCE, ...(org.financeSettings ?? {}) };
    const plan = planFor(org.membershipTier);
    const feeRate = org.platformFeeRateOverride ?? plan.feeRateBps;
    const scale = days / 30;

    const os = await db
      .select({ o: orders, method: checkouts.method })
      .from(orders)
      .innerJoin(checkouts, eq(checkouts.id, orders.checkoutId))
      .where(and(eq(orders.sellerOrgId, orgId), isNotNull(orders.paidAt), gte(orders.paidAt, since), inArray(orders.status, [...REAL])));
    const ids = os.map((r) => r.o.id);
    const [items, sets, refs] = ids.length
      ? await Promise.all([
          db
            .select({ orderId: orderItems.orderId, pieces: orderItems.pieces, net: orderItems.net, vatRate: orderItems.vatRate, unitCost: products.unitCost })
            .from(orderItems)
            .innerJoin(products, eq(products.id, orderItems.productId))
            .where(inArray(orderItems.orderId, ids)),
          db.select().from(settlements).where(inArray(settlements.orderId, ids)),
          db.select().from(refunds).where(inArray(refunds.orderId, ids)),
        ])
      : [[], [], []];

    // Satış ve KDV (iadeler oransal düşülür)
    let grossSales = 0;
    let netSales = 0;
    let outputVat = 0;
    let refundGross = 0;
    for (const { o } of os) {
      const refunded = refs.filter((r) => r.orderId === o.id).reduce((s, r) => s + r.amount, 0);
      const keep = o.gross ? Math.max(0, (o.gross - refunded) / o.gross) : 0;
      grossSales += o.gross;
      refundGross += refunded;
      netSales += Math.round(o.net * keep);
      outputVat += Math.round(o.vat * keep);
    }

    // SMM: girilmiş maliyet, yoksa varsayılan oran
    let cogs = 0;
    let inputVatGoods = 0;
    let estimatedLines = 0;
    for (const it of items) {
      const lineCost = it.unitCost != null ? it.unitCost * it.pieces : Math.round(it.net * DEFAULT_COST_RATIO);
      if (it.unitCost == null) estimatedLines++;
      cogs += lineCost;
      inputVatGoods += Math.round((lineCost * it.vatRate) / 10_000);
    }

    // Platform ve ödeme giderleri: hakediş yapılmışsa gerçek, yapılmamışsa aynı formülle tahmin
    let platformFee = 0;
    let platformFeeVat = 0;
    let paymentFee = 0;
    let stopaj = 0;
    let pendingPayout = 0;
    const settledDays: number[] = [];
    for (const { o, method } of os) {
      const s = sets.filter((x) => x.orderId === o.id);
      if (s.length) {
        platformFee += s.reduce((a, x) => a + x.platformFee, 0);
        platformFeeVat += s.reduce((a, x) => a + x.platformFeeVat, 0);
        paymentFee += s.reduce((a, x) => a + x.paymentFee, 0);
        stopaj += s.reduce((a, x) => a + x.stopaj, 0);
        const last = s.reduce((a, x) => (x.createdAt > a ? x.createdAt : a), s[0]!.createdAt);
        if (o.status === "COMPLETED" && o.paidAt) settledDays.push((last.getTime() - o.paidAt.getTime()) / DAY);
      } else {
        const b = computeSettlement({ gross: o.gross, net: o.net }, method, undefined, feeRate);
        platformFee += b.platformFee;
        platformFeeVat += b.platformFeeVat;
        paymentFee += b.paymentFee;
        stopaj += b.stopaj;
        pendingPayout += b.payout;
      }
    }

    const membership = Math.round((org.membershipPeriod === "YEARLY" ? plan.yearlyMonthlyPrice : plan.monthlyPrice) * scale);
    const logistics = Math.round((netSales * fin.logisticsBps) / 10_000);
    const fixedOpex = Math.round(fin.monthlyOpex * scale);
    const depreciation = Math.round(fin.monthlyDepreciation * scale);

    const grossProfit = netSales - cogs;
    const opex = platformFee + paymentFee + membership + logistics + fixedOpex;
    const ebitda = grossProfit - opex;
    const ebit = ebitda - depreciation;
    const financeCost = 0; // vade farkı alıcıya yansır; satıcı finansman gideri yok
    const preTax = ebit - financeCost;

    // Vergi: dönem kârı yıllığa çevrilip tarife uygulanır, sonra döneme indirgenir
    const annualProfit = Math.round(preTax * (365 / days));
    const taxFor = (t: TaxType) => Math.round(annualTax(annualProfit, t) * (days / 365));
    const tax = taxFor(fin.taxType);
    const netProfit = preTax - tax;

    // Operasyon göstergeleri
    const buyers = new Map<string, number>();
    for (const { o } of os) buyers.set(o.buyerOrgId, (buyers.get(o.buyerOrgId) ?? 0) + 1);
    const disputed = os.filter(({ o }) => o.status === "DISPUTED" || refs.some((r) => r.orderId === o.id)).length;
    const pct = (a: number) => (netSales ? Math.round((a / netSales) * 10_000) : 0);

    return {
      days,
      settings: fin,
      orders: os.length,
      lines: [
        { key: "grossSales", label: "Brüt satış (KDV dahil)", amount: grossSales },
        { key: "refunds", label: "İade ve itiraz kesintisi", amount: -refundGross },
        { key: "outputVat", label: "Hesaplanan KDV", amount: -outputVat },
        { key: "netSales", label: "Net satış", amount: netSales, total: true, bps: 10_000 },
        { key: "cogs", label: "Satılan malın maliyeti (SMM)", amount: -cogs, bps: -pct(cogs), note: estimatedLines ? `${estimatedLines} kalemde maliyet girilmemiş, %${DEFAULT_COST_RATIO * 100} varsayıldı` : undefined },
        { key: "grossProfit", label: "Brüt kâr", amount: grossProfit, total: true, bps: pct(grossProfit) },
        { key: "platformFee", label: `Platform güvenli ödeme bedeli (%${(feeRate / 100).toLocaleString("tr-TR")})`, amount: -platformFee, bps: -pct(platformFee) },
        { key: "paymentFee", label: "Ödeme işlem bedeli", amount: -paymentFee, bps: -pct(paymentFee) },
        { key: "membership", label: `Üyelik (${plan.name})`, amount: -membership, bps: -pct(membership) },
        { key: "logistics", label: `Kargo ve ambalaj (net satışın %${(fin.logisticsBps / 100).toLocaleString("tr-TR")}'i)`, amount: -logistics, bps: -pct(logistics) },
        { key: "fixedOpex", label: "Sabit giderler (kira, personel, enerji payı)", amount: -fixedOpex, bps: -pct(fixedOpex) },
        { key: "ebitda", label: "FAVÖK", amount: ebitda, total: true, bps: pct(ebitda), hint: "Faiz, amortisman ve vergi öncesi kâr" },
        { key: "depreciation", label: "Amortisman", amount: -depreciation, bps: -pct(depreciation) },
        { key: "ebit", label: "Faaliyet kârı (FVÖK)", amount: ebit, total: true, bps: pct(ebit) },
        { key: "financeCost", label: "Finansman gideri", amount: -financeCost, note: "Taksit vade farkını alıcı öder" },
        { key: "preTax", label: "Vergi öncesi kâr", amount: preTax, total: true, bps: pct(preTax) },
        { key: "tax", label: fin.taxType === "LTD" ? "Kurumlar vergisi karşılığı (%25)" : "Gelir vergisi karşılığı (tahmini)", amount: -tax, bps: -pct(tax) },
        { key: "netProfit", label: "Net kâr", amount: netProfit, total: true, bps: pct(netProfit) },
      ],
      kpis: {
        netSales,
        grossMarginBps: pct(grossProfit),
        ebitda,
        ebitdaMarginBps: pct(ebitda),
        netProfit,
        netMarginBps: pct(netProfit),
        avgOrderNet: os.length ? Math.round(netSales / os.length) : 0,
        repeatBuyerBps: buyers.size ? Math.round(([...buyers.values()].filter((n) => n > 1).length / buyers.size) * 10_000) : 0,
        disputeRateBps: os.length ? Math.round((disputed / os.length) * 10_000) : 0,
        cashCycleDays: settledDays.length ? Math.round((settledDays.reduce((a, b) => a + b, 0) / settledDays.length) * 10) / 10 : null,
        pendingPayout,
      },
      vat: {
        output: outputVat,
        inputGoods: inputVatGoods,
        inputPlatform: platformFeeVat,
        payable: outputVat - inputVatGoods - platformFeeVat,
      },
      tax: {
        year: INCOME_TAX_YEAR,
        type: fin.taxType,
        annualProfit,
        marginalRateBps: marginalRateBps(annualProfit),
        sahis: { annual: incomeTax(annualProfit), period: taxFor("SAHIS") },
        ltd: { annual: annualTax(annualProfit, "LTD"), period: taxFor("LTD"), rateBps: CORPORATE_TAX_BPS, dividendWithholdingBps: DIVIDEND_WITHHOLDING_BPS },
        breakEvenAnnual: companyBreakEven(),
        stopajWithheld: stopaj,
        deductible: [
          { label: "Satılan malın maliyeti (alış faturaları)", amount: cogs },
          { label: "Platform güvenli ödeme bedeli (Al Götür faturası)", amount: platformFee },
          { label: "Ödeme işlem bedeli (PSP faturası)", amount: paymentFee },
          { label: "Üyelik ücreti (Al Götür faturası)", amount: membership },
          { label: "Kargo ve ambalaj", amount: logistics },
          { label: "Sabit giderler ve amortisman", amount: fixedOpex + depreciation },
        ],
      },
    };
  });

  app.post("/seller/finance-settings", { preHandler: requireOrgType("SELLER") }, async (req) => {
    const body = z
      .object({
        monthlyOpex: z.number().int().min(0).max(100_000_000_00),
        logisticsBps: z.number().int().min(0).max(5000),
        monthlyDepreciation: z.number().int().min(0).max(100_000_000_00),
        taxType: z.enum(["SAHIS", "LTD"]),
      })
      .parse(req.body);
    await db.update(organizations).set({ financeSettings: body }).where(eq(organizations.id, req.user.orgId));
    return body;
  });
}
