/**
 * Etki ölçümü: her korumanın bu kurulumda ne yaptığı, kendi kaydından sayılır. İki kaynak ayrı gösterilir:
 * platformdaki işlemler (demo hesaplarda kurgusal) ve risk modelinin sentetik veride zaman bölmeli doğrulaması.
 * Tahmini kazanç sunulmaz; pilotta ölçülecek göstergeler ayrıca listelenir.
 */
import { and, count, eq, inArray, isNotNull, sql, sum } from "drizzle-orm";
import { auditLog, disputes, messages, orders, orgAiDocuments } from "../../db/schema";
import type { OperatorSignals } from "../../integrations";
import type { DbOrTx } from "../../lib/core";
import { OPEN_STATUSES } from "../admin/riskcenter";
import { withFraud } from "../docs/fraud";
import { operatorOverview } from "../operator/admin";
import { loadValidation } from "../risk/service";
import { vadePortfolio } from "../vade/plans";

const n = (x: unknown) => Number(x ?? 0);

export async function impactReport(db: DbOrTx, op: OperatorSignals, now: Date) {
  // ── Güvenli ödeme ──
  const [paid] = await db.select({ c: count(), g: sum(orders.gross) }).from(orders).where(isNotNull(orders.paidAt));
  const [held] = await db
    .select({ c: count(), g: sum(orders.gross) })
    .from(orders)
    .where(inArray(orders.status, OPEN_STATUSES.filter((s) => s !== "PENDING_PAYMENT")));
  const [disp] = await db.select({ c: count(), claimed: sum(disputes.claimedGross), refunded: sum(disputes.refundGross) }).from(disputes);
  const [openDisp] = await db.select({ claimed: sum(disputes.claimedGross) }).from(disputes).where(eq(disputes.status, "OPEN"));

  // ── Sipariş risk modeli (sentetik veri, zaman bölmeli doğrulama) ──
  const v = await loadValidation(db);
  const problem = v.targets.find((t) => t.target === "problem")!;
  const model = problem.methods.find((m) => m.method.includes("sohbet")) ?? problem.methods.at(-1)!;
  const karne = problem.methods.find((m) => m.method === "Karne");

  // ── Belge sahteciliği ──
  const docs = await withFraud(db, await db.select().from(orgAiDocuments), now);

  // ── Operatör sinyali ──
  const lines = await operatorOverview(db, op, now);
  const [holds] = await db.select({ c: count() }).from(auditLog).where(eq(auditLog.action, "OPERATOR_HOLD"));

  // ── Vadeli alım ──
  const vade = (await vadePortfolio(db, now)).summary;

  // ── Kaçak (platform dışına çekme) ──
  const [leak] = await db.select({ c: count() }).from(messages).where(sql`jsonb_array_length(${messages.leakageFindings}) > 0`);
  const [msgs] = await db.select({ c: count() }).from(messages);

  return {
    generatedAt: now.toISOString(),
    escrow: {
      orders: n(paid!.c),
      volume: n(paid!.g),
      heldNow: n(held!.g),
      heldOrders: n(held!.c),
      disputes: n(disp!.c),
      disputeRate: n(paid!.c) ? n(disp!.c) / n(paid!.c) : 0,
      disputedHeld: n(openDisp!.claimed),
      refunded: n(disp!.refunded),
    },
    risk: {
      trainOrders: v.trainOrders,
      testOrders: v.testOrders,
      split: v.split,
      eventRate: problem.eventRate,
      auc: model.auc,
      karneAuc: karne?.auc ?? null,
      top20Capture: model.top20Capture,
      highBand: v.highBand,
      note: v.note,
    },
    docs: {
      checked: docs.length,
      flagged: docs.filter((d) => d.fraud.level !== "temiz").length,
      high: docs.filter((d) => d.fraud.level === "yuksek").length,
    },
    operator: {
      lines: lines.summary.lines,
      recentSwap: lines.summary.yuksek,
      watch: lines.summary.dikkat,
      holderMismatch: lines.summary.holderMismatch,
      holds: n(holds!.c),
      live: lines.operator !== "mock",
    },
    vade: {
      financed: vade.financedTotal,
      outstanding: vade.outstanding,
      open: vade.open,
      overdue: vade.overdue,
      overdueAmount: vade.overdueAmount,
      collection: vade.collection,
      paid: vade.paid,
      onTimeRate: vade.onTimeRate,
      feeEarned: vade.feeEarned + vade.lateFeeEarned,
    },
    leakage: { flagged: n(leak!.c), messages: n(msgs!.c) },
    /** Gerçek etkiyi ölçmek için pilotta izlenecek göstergeler (bugün ölçülemez) */
    pilot: [
      { metric: "İtiraz ve iade oranı", how: "Risk skoruna göre önlem alınan siparişler ile alınmayanlar karşılaştırılır" },
      { metric: "Dolandırıcılık kaybı", how: "Sahte belgeyle onaylanan satıcı ve ele geçirilen hesaptan çıkan ödeme tutarı" },
      { metric: "Vadeli alımda gecikme ve temerrüt", how: "Vade bazında zamanında ödeme oranı, 30 gün üzeri gecikme" },
      { metric: "Satıcının tahsilat süresi", how: "Siparişten paranın satıcıya geçmesine kadar geçen gün" },
      { metric: "Platform dışına kayan sipariş", how: "Kaçak uyarısı alan sohbetlerden siparişe dönen oran" },
    ],
  };
}
