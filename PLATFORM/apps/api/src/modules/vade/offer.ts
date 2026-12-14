import { and, eq, gte, inArray } from "drizzle-orm";
import { checkouts, disputes, orders, organizations, vadePlans } from "../../db/schema";
import type { DbOrTx } from "../../lib/core";
import type { OperatorSignals } from "../../integrations";
import { checkUserLine } from "../operator/signals";
import { operatorTrust, TRUST_POLICY } from "../operator/trust";
import { latestChat, scoreOrder } from "../risk/service";
import { VADE_POLICY, vadeOffer, type BuyerHistory, type OrderForVade, type VadeHistory } from "./policy";

const DAY = 86_400_000;
const YEAR = 365 * DAY;
/** Ödemesi beklenen siparişin vadeli kısmı bu süre limitte tutulur; ödenmeyen sipariş limiti kilitlemez */
const PENDING_HOLD_MS = DAY;

export const OPEN_PLAN = ["ACTIVE", "OVERDUE", "COLLECTION"] as const;

/** Planın kalan anaparası */
export const principalLeft = (p: { financed: number; principalReduced: number }) => p.financed - p.principalReduced;

/** Alıcının vadeli alım geçmişi: açık vadeler limitten düşer, gecikme vadeyi kapatır, zamanında ödeme limiti artırır */
export async function vadeHistory(db: DbOrTx, orgId: string, now = new Date()): Promise<VadeHistory> {
  const since = new Date(now.getTime() - YEAR);
  const plans = await db
    .select({ status: vadePlans.status, financed: vadePlans.financed, principalReduced: vadePlans.principalReduced, dueDate: vadePlans.dueDate, paidAt: vadePlans.paidAt, createdAt: vadePlans.createdAt })
    .from(vadePlans)
    .where(eq(vadePlans.buyerOrgId, orgId));
  const h: VadeHistory = { outstanding: 0, overdue: 0, overdueAmount: 0, collection: 0, paidOnTime: 0, paidLate: 0 };
  for (const p of plans) {
    const left = principalLeft(p);
    if ((OPEN_PLAN as readonly string[]).includes(p.status)) h.outstanding += left;
    if (p.status === "PENDING" && now.getTime() - p.createdAt.getTime() < PENDING_HOLD_MS) h.outstanding += left;
    if (p.status === "OVERDUE") {
      h.overdue++;
      h.overdueAmount += left;
    }
    if (p.status === "COLLECTION" && p.createdAt >= since) h.collection++;
    if (p.status === "PAID" && p.paidAt && p.dueDate && p.paidAt >= since) {
      if (p.paidAt.getTime() <= p.dueDate.getTime()) h.paidOnTime++;
      else h.paidLate++;
    }
  }
  return h;
}

/** Alıcının son 12 aydaki ödeme ve sipariş geçmişi (vadeli alım limiti için) */
export async function buyerHistory(db: DbOrTx, orgId: string, now = new Date()): Promise<BuyerHistory> {
  const since = new Date(now.getTime() - YEAR);
  const [org] = await db.select({ verificationStatus: organizations.verificationStatus }).from(organizations).where(eq(organizations.id, orgId));
  const done = await db
    .select({ gross: orders.gross })
    .from(orders)
    .where(and(eq(orders.buyerOrgId, orgId), eq(orders.status, "COMPLETED"), gte(orders.createdAt, since)));
  const mine = await db.select({ id: orders.id }).from(orders).where(and(eq(orders.buyerOrgId, orgId), gte(orders.createdAt, since)));
  const disputed = mine.length ? await db.select({ id: disputes.id }).from(disputes).where(inArray(disputes.orderId, mine.map((o) => o.id))) : [];
  const unpaid = await db
    .select({ id: checkouts.id })
    .from(checkouts)
    .where(and(eq(checkouts.buyerOrgId, orgId), inArray(checkouts.status, ["EXPIRED", "FAILED"]), gte(checkouts.createdAt, since)));
  return {
    verified: org?.verificationStatus === "VERIFIED",
    completedOrders: done.length,
    completedVolume: done.reduce((s, o) => s + o.gross, 0),
    disputes: disputed.length,
    unpaidCheckouts: unpaid.length,
    vade: await vadeHistory(db, orgId, now),
  };
}

/** Fiyatlanmış sepetin satıcı grupları (trade/service priceCart çıktısı; döngüsel içe aktarmayı önlemek için yapısal tip) */
export interface PricedForVade {
  sellerGroups: { seller: { id: string; legalName: string }; lines: { product: { title: string }; price: { gross: number; pieces: number; unitPrice: number } }[]; totals: { gross: number } }[];
}

/**
 * Vadeli alım teklifi: sepet için limit, açık vadeler ve satıcı başına karar. Sipariş riski risk modelinden gelir
 * (her satıcının sepetteki en büyük kalemi ve, rıza varsa, alıcının o satıcıyla son sohbeti). Teklif ekranı ve
 * siparişin kurulması aynı fonksiyonu kullanır: alıcı ekranda gördüğünden fazlasını vadeye alamaz.
 */
export async function buildVadeOffer(
  ctx: { db: DbOrTx; operator: OperatorSignals; now: Date },
  actor: { userId: string; orgId: string },
  priced: PricedForVade,
) {
  const { db, now } = ctx;
  const history = await buyerHistory(db, actor.orgId, now);
  const line = await checkUserLine(db, ctx.operator, actor.userId, now);
  history.line = { level: line.level, text: line.text, cause: line.cause };
  const trust = await operatorTrust(db, ctx.operator, actor, now);
  history.operator = { level: trust.level, factor: trust.factor, text: trust.text };
  const forVade: OrderForVade[] = [];
  for (const g of priced.sellerGroups) {
    const main = [...g.lines].sort((a, b) => b.price.gross - a.price.gross)[0]!;
    const risk = await scoreOrder(db, {
      sellerOrgId: g.seller.id,
      productTitle: main.product.title,
      quantity: main.price.pieces,
      unitPrice: main.price.unitPrice,
      messages: await latestChat(db, { userId: actor.userId, orgId: actor.orgId }, g.seller.id),
    });
    forVade.push({
      sellerId: g.seller.id,
      sellerName: g.seller.legalName,
      gross: g.totals.gross,
      risk: { probability: risk.probability, level: risk.level, levelLabel: risk.levelLabel, baseRate: risk.baseRate, actions: risk.actions },
    });
  }
  // Arayüz için: operatör sinyali bu alıcının limitini etkileyebilir mi (platform geçmişi ince mi)
  const appliesToLimit = history.completedOrders < VADE_POLICY.operatorThinFileOrders;
  return { ...vadeOffer(history, forVade, now), operator: { ...trust, appliesToLimit, strongLimit: Math.round(VADE_POLICY.starterLimit * TRUST_POLICY.strongFactor) } };
}

/** Vadeye alınan tutarı vadeye uygun siparişlere tutarlarıyla orantılı dağıtır (yuvarlama farkı sonuncuya) */
export function allocateFinanced(orders: { sellerId: string; gross: number; decision: string }[], financed: number): Map<string, number> {
  const eligible = orders.filter((o) => o.decision !== "pesin");
  const total = eligible.reduce((s, o) => s + o.gross, 0);
  const out = new Map<string, number>();
  if (!total || financed <= 0) return out;
  let left = financed;
  eligible.forEach((o, i) => {
    const share = i === eligible.length - 1 ? left : Math.min(o.gross, Math.floor((financed * o.gross) / total));
    out.set(o.sellerId, share);
    left -= share;
  });
  return out;
}
