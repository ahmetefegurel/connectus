/** Sipariş risk modeli: kayıtları yükleme (rıza filtresiyle), eğitim ve doğrulama önbelleği */
import { and, asc, desc, eq } from "drizzle-orm";
import { conversations, messages, tradeConversations } from "../../db/schema";
import type { DbOrTx } from "../../lib/core";
import { hasConsent, orgsWithConsent } from "../consent/service";
import { familyOf } from "../karne/vocab";
import { featuresAt, orderExamples, type RiskRow } from "./features";
import { evaluateRisk, type RiskValidation } from "./evaluate";
import { explain, train, type RiskExplanation, type RiskModel } from "./model";

const TTL = 5 * 60_000;
const cache = new WeakMap<object, { at: number; rows?: RiskRow[]; model?: RiskModel; validation?: RiskValidation }>();
const slot = (db: DbOrTx) => {
  let s = cache.get(db);
  if (!s || Date.now() - s.at > TTL) cache.set(db, (s = { at: Date.now() }));
  return s;
};
export const clearRiskCache = (db: DbOrTx) => cache.delete(db);

/** Karne ile aynı kural: gerçek yazışmalar yalnızca satıcı "sohbet_analizi" rızası verdiyse kullanılır */
export async function loadRiskRows(db: DbOrTx): Promise<RiskRow[]> {
  const s = slot(db);
  if (s.rows) return s.rows;
  const all = await db
    .select({
      id: tradeConversations.id,
      sellerOrgId: tradeConversations.sellerOrgId,
      family: tradeConversations.family,
      productTitle: tradeConversations.productTitle,
      quantity: tradeConversations.quantity,
      unitPrice: tradeConversations.unitPrice,
      messages: tradeConversations.messages,
      facts: tradeConversations.facts,
      synthetic: tradeConversations.synthetic,
      startedAt: tradeConversations.startedAt,
    })
    .from(tradeConversations);
  const realSellers = [...new Set(all.filter((r) => !r.synthetic).map((r) => r.sellerOrgId))];
  const allowed = await orgsWithConsent(db, "sohbet_analizi", realSellers);
  return (s.rows = all.filter((r) => r.synthetic || allowed.has(r.sellerOrgId)));
}

/** Canlı model: sonucu belli olan TÜM siparişlerle eğitilir */
export async function loadModel(db: DbOrTx): Promise<{ model: RiskModel; rows: RiskRow[] }> {
  const s = slot(db);
  const rows = await loadRiskRows(db);
  if (!s.model) {
    const ex = orderExamples(rows);
    s.model = train(ex.map((e) => e.ctx.vector), ex.map((e) => e.y));
  }
  return { model: s.model, rows };
}

export async function loadValidation(db: DbOrTx): Promise<RiskValidation> {
  const s = slot(db);
  if (s.validation) return s.validation;
  const { model: _trainOnly, ...v } = evaluateRisk(await loadRiskRows(db));
  return (s.validation = v);
}

export interface OrderToScore {
  sellerOrgId: string;
  productTitle: string;
  quantity: number;
  /** Birim fiyat, kuruş */
  unitPrice: number;
  promisedDays?: number | null;
  messages?: { from: "buyer" | "seller"; text: string; at: number }[];
}

/** Henüz verilmemiş bir siparişi canlı modelle puanla (sohbet yoksa sohbet sinyalleri gerekçe yazılmaz) */
export async function scoreOrder(db: DbOrTx, o: OrderToScore): Promise<RiskExplanation> {
  const { model, rows } = await loadModel(db);
  const msgs = o.messages ?? [];
  const target = {
    sellerOrgId: o.sellerOrgId,
    family: familyOf(o.productTitle) ?? "",
    productTitle: o.productTitle,
    quantity: o.quantity,
    unitPrice: o.unitPrice,
    messages: msgs,
    facts: { ordered: false, promisedDays: o.promisedDays ?? null, deliveredDays: null, returned: false },
  };
  return explain(model, featuresAt(target, rows, Date.now()), { chat: msgs.length > 0 });
}

/**
 * Alıcının bu satıcıyla en son canlı sohbetinin mesajları, dakika cinsinden zamanla. Yazışma analizi karnedeki gibi
 * iki tarafın da "sohbet_analizi" rızasına bağlı; rıza yoksa ya da sohbet yoksa boş döner.
 */
export async function latestChat(db: DbOrTx, buyer: { userId: string; orgId: string }, sellerOrgId: string) {
  const [mine, sellerOk] = await Promise.all([hasConsent(db, buyer.userId, "sohbet_analizi"), orgsWithConsent(db, "sohbet_analizi", [sellerOrgId])]);
  if (!mine || !sellerOk.has(sellerOrgId)) return [];
  const [conv] = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(and(eq(conversations.buyerOrgId, buyer.orgId), eq(conversations.sellerOrgId, sellerOrgId)))
    .orderBy(desc(conversations.lastMessageAt))
    .limit(1);
  if (!conv) return [];
  const msgs = await db.select({ senderOrgId: messages.senderOrgId, body: messages.body, createdAt: messages.createdAt }).from(messages).where(eq(messages.conversationId, conv.id)).orderBy(asc(messages.createdAt));
  const t0 = msgs[0]?.createdAt.getTime() ?? 0;
  return msgs.map((m) => ({ from: (m.senderOrgId === sellerOrgId ? "seller" : "buyer") as "seller" | "buyer", at: Math.round((m.createdAt.getTime() - t0) / 60_000), text: m.body }));
}
