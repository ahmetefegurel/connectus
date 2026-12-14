/**
 * Risk merkezi: operasyon ekibinin tek sayfası.
 *
 * Ayrı ayrı çalışan dört sinyali bir araya getirir; yeni bir skor üretmez, her satırın nedeni kendi modülünden gelir:
 *  1. Açık siparişler: risk modeli her açık siparişi sipariş anındaki bilgiyle puanlar (iade/itiraz ve gecikme olasılığı, nedenleri).
 *  2. Satıcılar: geçmiş siparişlerde iade ve gecikme oranı, şüpheli belge, platform dışına çekme (kaçak) mesajı, açık itiraz.
 *  3. Alıcılar: vadeli alım limiti ve limiti düşüren nedenler (vade kuralları).
 *  4. Model sağlığı: zaman bölmeli doğrulamada "yüksek" bandın gerçekten daha sorunlu bitip bitmediği.
 *  5. Operatör sinyali: hesaba bağlı telefon hattında yakın zamanda SIM değişikliği (hesap ele geçirme belirtisi).
 */
import { and, asc, desc, eq, inArray, lte, sql } from "drizzle-orm";
import { conversations, disputes, messages, orderItems, orders, organizations, orgAiDocuments, users } from "../../db/schema";
import type { OperatorSignals } from "../../integrations";
import type { DbOrTx } from "../../lib/core";
import { orgsWithConsent } from "../consent/service";
import { withFraud, type FraudLevel } from "../docs/fraud";
import { familyOf } from "../karne/vocab";
import { featuresAt, isLate } from "../risk/features";
import { explain, type RiskLevel } from "../risk/model";
import { loadModel, loadRiskRows, loadValidation } from "../risk/service";
import { checkLine, worstLine, type LineCheck } from "../operator/signals";
import { buyerLimit } from "../vade/policy";
import { buyerHistory } from "../vade/routes";

/** Henüz kapanmamış siparişler: ödeme bekleyen, emanette, kargoda, teslim edilmiş (onay bekliyor), itirazlı */
export const OPEN_STATUSES = ["PENDING_PAYMENT", "PAID_HELD", "SHIPPED", "DELIVERED", "DISPUTED"] as const;
const LEVEL_ORDER: Record<RiskLevel, number> = { yuksek: 0, orta: 1, dusuk: 2 };
const DAY = 86_400_000;
const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** Belge sahteciliği kuyruğu: şüpheli ya da yüksek şüpheli belgeler, en riskliler önce */
export async function fraudQueue(db: DbOrTx) {
  const rows = await db
    .select({ doc: orgAiDocuments, orgName: organizations.legalName })
    .from(orgAiDocuments)
    .innerJoin(organizations, eq(organizations.id, orgAiDocuments.orgId))
    .orderBy(desc(orgAiDocuments.createdAt));
  const names = new Map(rows.map((r) => [r.doc.orgId, r.orgName]));
  const docs = await withFraud(db, rows.map((r) => r.doc));
  const order: Record<FraudLevel, number> = { yuksek: 0, supheli: 1, temiz: 2 };
  const flagged = docs
    .filter((d) => d.fraud.level !== "temiz")
    .sort((a, b) => order[a.fraud.level] - order[b.fraud.level])
    .map((d) => ({
      id: d.id,
      orgId: d.orgId,
      orgName: names.get(d.orgId) ?? "",
      docType: d.docType,
      fileName: d.fileName,
      documentNo: (d.extract.documentNo as string | null) ?? null,
      issuer: (d.extract.issuer as string | null) ?? null,
      validUntil: (d.extract.validUntil as string | null) ?? null,
      verdict: d.consistency.verdict,
      source: d.source,
      createdAt: d.createdAt,
      fraud: { level: d.fraud.level, rules: d.fraud.rules, summary: d.fraud.summary },
      sharedWith: [...new Set([...d.fraud.peers.sameFile, ...d.fraud.peers.sameNumber])].map((id) => names.get(id) ?? id),
    }));
  return { total: docs.length, flagged };
}

/**
 * Siparişten önceki yazışma (dakika cinsinden zamanla). Yazışma analizi karnedeki gibi iki firmanın da "sohbet_analizi"
 * rızasına bağlı; rıza ya da sohbet yoksa boş döner ve sohbet sinyalleri gerekçeye yazılmaz.
 */
async function chatBefore(db: DbOrTx, buyerOrgId: string, sellerOrgId: string, until: Date, consented: Set<string>) {
  if (!consented.has(buyerOrgId) || !consented.has(sellerOrgId)) return [];
  const [conv] = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(and(eq(conversations.buyerOrgId, buyerOrgId), eq(conversations.sellerOrgId, sellerOrgId)));
  if (!conv) return [];
  const msgs = await db
    .select({ senderOrgId: messages.senderOrgId, body: messages.body, createdAt: messages.createdAt })
    .from(messages)
    .where(and(eq(messages.conversationId, conv.id), lte(messages.createdAt, until)))
    .orderBy(asc(messages.createdAt));
  const t0 = msgs[0]?.createdAt.getTime() ?? 0;
  return msgs.map((m) => ({ from: (m.senderOrgId === sellerOrgId ? "seller" : "buyer") as "seller" | "buyer", at: Math.round((m.createdAt.getTime() - t0) / 60_000), text: m.body }));
}

/** Telefonu olan tüm kullanıcıların hat sinyali; firma başına en riskli hat */
async function lineSignals(db: DbOrTx, op: OperatorSignals | undefined, now: Date) {
  const byOrg = new Map<string, LineCheck>();
  const alerts: { orgId: string; person: string; line: LineCheck }[] = [];
  if (!op) return { byOrg, alerts };
  const people = await db.select({ orgId: users.orgId, fullName: users.fullName, phone: users.phone }).from(users);
  const checked = await Promise.all(people.filter((p) => p.phone).map(async (p) => ({ ...p, line: await checkLine(op, p.phone, now) })));
  for (const c of checked) {
    const w = worstLine([c.line, ...(byOrg.has(c.orgId) ? [byOrg.get(c.orgId)!] : [])])!;
    byOrg.set(c.orgId, w);
    if (c.line.level === "yuksek" || c.line.level === "dikkat") alerts.push({ orgId: c.orgId, person: c.fullName, line: c.line });
  }
  return { byOrg, alerts };
}

export async function riskCenter(db: DbOrTx, now = new Date(), op?: OperatorSignals) {
  const [{ model, rows }, validation] = await Promise.all([loadModel(db), loadValidation(db)]);
  const orgRows = await db.select({ id: organizations.id, name: organizations.legalName, type: organizations.type, status: organizations.verificationStatus }).from(organizations);
  const name = new Map(orgRows.map((o) => [o.id, o.name]));
  const lines = await lineSignals(db, op, now);
  const lineAlertOf = (orgId: string) => {
    const l = lines.byOrg.get(orgId);
    return l && (l.level === "yuksek" || l.level === "dikkat") ? { level: l.level, text: l.text } : null;
  };

  // ── 1. Açık siparişler, risk modeliyle ──
  const open = await db
    .select({ id: orders.id, orderNo: orders.orderNo, buyerOrgId: orders.buyerOrgId, sellerOrgId: orders.sellerOrgId, status: orders.status, gross: orders.gross, createdAt: orders.createdAt })
    .from(orders)
    .where(inArray(orders.status, [...OPEN_STATUSES]))
    .orderBy(desc(orders.createdAt));
  const items = open.length
    ? await db
        .select({ orderId: orderItems.orderId, title: orderItems.titleSnapshot, pieces: orderItems.pieces, unitPrice: orderItems.unitPrice, gross: orderItems.gross })
        .from(orderItems)
        .where(inArray(orderItems.orderId, open.map((o) => o.id)))
    : [];
  const openDisputes = await db
    .select({ orderId: disputes.orderId, claimedGross: disputes.claimedGross, reason: disputes.reason, createdAt: disputes.createdAt, sellerOrgId: orders.sellerOrgId })
    .from(disputes)
    .innerJoin(orders, eq(orders.id, disputes.orderId))
    .where(eq(disputes.status, "OPEN"));
  const disputeOf = new Map(openDisputes.map((d) => [d.orderId, d]));
  const consented = await orgsWithConsent(db, "sohbet_analizi", [...new Set(open.flatMap((o) => [o.buyerOrgId, o.sellerOrgId]))]);

  const scored = [];
  for (const o of open) {
    const lines = items.filter((i) => i.orderId === o.id);
    const main = [...lines].sort((a, b) => b.gross - a.gross)[0];
    if (!main) continue;
    const msgs = await chatBefore(db, o.buyerOrgId, o.sellerOrgId, o.createdAt, consented);
    const target = {
      sellerOrgId: o.sellerOrgId,
      family: familyOf(main.title) ?? "",
      productTitle: main.title,
      quantity: main.pieces,
      unitPrice: main.unitPrice,
      messages: msgs,
      facts: { ordered: false, promisedDays: null, deliveredDays: null, returned: false },
    };
    // Sipariş anındaki bilgiyle: satıcı geçmişi ve platform ortalamaları o ana kadar sonucu belli olan kayıtlardan
    const risk = explain(model, featuresAt(target, rows, o.createdAt.getTime()), { chat: msgs.length > 0, k: 2 });
    const d = disputeOf.get(o.id);
    scored.push({
      id: o.id,
      orderNo: o.orderNo,
      status: o.status,
      buyer: name.get(o.buyerOrgId) ?? "",
      seller: name.get(o.sellerOrgId) ?? "",
      sellerOrgId: o.sellerOrgId,
      gross: o.gross,
      ageDays: Math.max(0, Math.floor((now.getTime() - o.createdAt.getTime()) / DAY)),
      mainItem: main.title,
      chatUsed: msgs.length > 0,
      risk: { probability: risk.probability, iade: risk.iade, gecikme: risk.gecikme, level: risk.level, levelLabel: risk.levelLabel, reasons: risk.up.map((u) => u.text), action: risk.actions[0] ?? null },
      dispute: d ? { reason: d.reason, claimedGross: d.claimedGross, openDays: Math.floor((now.getTime() - d.createdAt.getTime()) / DAY) } : null,
      /** Alıcı ya da satıcının telefon hattında yakın zamanda SIM değişikliği */
      line: lineAlertOf(o.buyerOrgId) ? { side: "alici" as const, ...lineAlertOf(o.buyerOrgId)! } : lineAlertOf(o.sellerOrgId) ? { side: "satici" as const, ...lineAlertOf(o.sellerOrgId)! } : null,
    });
  }
  // İtirazlı sipariş zaten gerçekleşmiş sorundur, en üstte; sonra risk seviyesi ve olasılık
  scored.sort((a, b) => Number(!!b.dispute) - Number(!!a.dispute) || LEVEL_ORDER[a.risk.level] - LEVEL_ORDER[b.risk.level] || b.risk.probability - a.risk.probability);
  const byLevel = { yuksek: 0, orta: 0, dusuk: 0 } as Record<RiskLevel, number>;
  for (const s of scored) byLevel[s.risk.level]++;
  const grossAtRisk = scored.filter((s) => s.risk.level !== "dusuk" || s.dispute).reduce((t, s) => t + s.gross, 0);

  // ── 2. Satıcılar: geçmiş sonuçlar + belge + kaçak + itiraz ──
  const known = rows.filter((r) => r.facts.ordered && r.facts.deliveredDays != null);
  const platform = {
    orders: known.length,
    iadeRate: known.length ? r3(known.filter((r) => r.facts.returned).length / known.length) : 0,
    gecikmeRate: known.length ? r3(known.filter(isLate).length / known.length) : 0,
  };
  const docs = await fraudQueue(db);
  const leakRows = await db
    .select({ orgId: messages.senderOrgId, n: sql<number>`count(*)::int` })
    .from(messages)
    .where(sql`jsonb_array_length(${messages.leakageFindings}) > 0`)
    .groupBy(messages.senderOrgId);
  const leak = new Map(leakRows.map((r) => [r.orgId, r.n]));

  const sellers = orgRows
    .filter((o) => o.type === "SELLER")
    .map((o) => {
      const mine = known.filter((r) => r.sellerOrgId === o.id);
      const iadeRate = mine.length ? r3(mine.filter((r) => r.facts.returned).length / mine.length) : null;
      const gecikmeRate = mine.length ? r3(mine.filter(isLate).length / mine.length) : null;
      const flaggedDocs = docs.flagged.filter((d) => d.orgId === o.id);
      const disputesOpen = openDisputes.filter((d) => d.sellerOrgId === o.id).length;
      const leakage = leak.get(o.id) ?? 0;
      const signals: { key: string; text: string; severity: "yuksek" | "orta" }[] = [];
      // Az siparişte oran yanıltır; en az 10 sonuçlanmış sipariş ve ortalamanın 1,5 katı
      if (iadeRate != null && mine.length >= 10 && iadeRate >= platform.iadeRate * 1.5)
        signals.push({ key: "iade", text: `Geçmiş ${mine.length} siparişte iade/itiraz oranı %${Math.round(iadeRate * 100)} (platform %${Math.round(platform.iadeRate * 100)})`, severity: iadeRate >= platform.iadeRate * 2 ? "yuksek" : "orta" });
      if (gecikmeRate != null && mine.length >= 10 && gecikmeRate >= platform.gecikmeRate * 1.5)
        signals.push({ key: "gecikme", text: `Geçmiş ${mine.length} siparişte gecikme oranı %${Math.round(gecikmeRate * 100)} (platform %${Math.round(platform.gecikmeRate * 100)})`, severity: gecikmeRate >= platform.gecikmeRate * 2 ? "yuksek" : "orta" });
      const high = flaggedDocs.filter((d) => d.fraud.level === "yuksek");
      if (high.length) signals.push({ key: "belge", text: `${high.map((d) => d.docType).join(", ")} belgesi: ${high[0]!.fraud.summary}`, severity: "yuksek" });
      else if (flaggedDocs.length) signals.push({ key: "belge", text: `${flaggedDocs.length} belge incelenmeli`, severity: "orta" });
      if (leakage) signals.push({ key: "kacak", text: `${leakage} mesajda platform dışına çekme girişimi`, severity: leakage >= 3 ? "yuksek" : "orta" });
      if (disputesOpen) signals.push({ key: "itiraz", text: `${disputesOpen} açık itiraz`, severity: "orta" });
      const line = lineAlertOf(o.id);
      if (line) signals.push({ key: "hat", text: line.level === "yuksek" ? `${line.text}; IBAN değişikliği kapalı` : line.text, severity: line.level === "yuksek" ? "yuksek" : "orta" });
      return { id: o.id, name: o.name, verification: o.status, orders: mine.length, iadeRate, gecikmeRate, flaggedDocs: flaggedDocs.length, leakage, disputesOpen, signals };
    })
    .filter((s) => s.signals.length > 0)
    .sort((a, b) => b.signals.filter((x) => x.severity === "yuksek").length - a.signals.filter((x) => x.severity === "yuksek").length || b.signals.length - a.signals.length);

  // ── 3. Alıcılar: vadeli alım limiti ──
  const buyers = [];
  for (const o of orgRows.filter((x) => x.type === "BUYER")) {
    const h = await buyerHistory(db, o.id, now);
    const line = lines.byOrg.get(o.id);
    if (line) h.line = { level: line.level, text: line.text };
    const l = buyerLimit(h);
    buyers.push({
      id: o.id,
      name: o.name,
      limit: l.limit,
      eligible: !l.blocker,
      blocker: l.blocker ?? null,
      history: h,
      reasons: l.reasons.filter((r) => r.effect !== "bilgi").map((r) => r.text),
    });
  }
  // Önce vade açılmayanlar, sonra limiti düşürülmüşler
  buyers.sort((a, b) => Number(a.eligible) - Number(b.eligible) || b.reasons.length - a.reasons.length || a.limit - b.limit);

  // ── 4. Model sağlığı ──
  const hb = validation.highBand;
  return {
    generatedAt: now.toISOString(),
    summary: {
      openOrders: scored.length,
      byLevel,
      grossAtRisk,
      openDisputes: openDisputes.length,
      disputedGross: openDisputes.reduce((t, d) => t + d.claimedGross, 0),
      flaggedDocs: docs.flagged.length,
      highFraudDocs: docs.flagged.filter((d) => d.fraud.level === "yuksek").length,
      leakageMessages: leakRows.reduce((t, r) => t + r.n, 0),
      sellersWithSignals: sellers.length,
      buyersBlocked: buyers.filter((b) => !b.eligible).length,
      lineAlerts: lines.alerts.length,
      lineHolds: lines.alerts.filter((a) => a.line.level === "yuksek").length,
    },
    orders: scored,
    sellers,
    buyers,
    docs: docs.flagged.slice(0, 10),
    /** Operatör sinyali: SIM'i yakın zamanda değişen hatlar, en yenisi önce */
    lines: lines.alerts
      .map((a) => ({ orgId: a.orgId, org: name.get(a.orgId) ?? "", orgType: orgRows.find((o) => o.id === a.orgId)?.type ?? "", person: a.person, ...a.line }))
      .sort((a, b) => (a.hoursSinceSwap ?? 1e9) - (b.hoursSinceSwap ?? 1e9)),
    operator: op?.name ?? null,
    platform,
    model: {
      trainedOn: model.trainedOn,
      baseRate: r3(model.baseRate),
      testOrders: validation.testOrders,
      highBand: { orders: hb.orders, problemRate: r3(hb.problemRate), overallRate: r3(hb.overallRate) },
      /** Yüksek bant ortalamadan belirgin şekilde daha sorunlu bitiyorsa model işe yarıyor */
      healthy: hb.orders >= 5 && hb.problemRate >= hb.overallRate * 1.3,
    },
    note: "Risk merkezi karar vermez; her satırın nedeni kendi modülünden gelir (risk modeli, belge kontrolü, kaçak tespiti, vade kuralları, operatör sinyali). Sohbet sinyalleri yalnızca iki firma da yazışma analizine izin verdiyse kullanılır.",
  };
}

export type RiskCenter = Awaited<ReturnType<typeof riskCenter>>;
