/** Sipariş risk modeli: kayıtları yükleme (rıza filtresiyle), eğitim ve doğrulama önbelleği */
import { tradeConversations } from "../../db/schema";
import type { DbOrTx } from "../../lib/core";
import { orgsWithConsent } from "../consent/service";
import { orderExamples, type RiskRow } from "./features";
import { evaluateRisk, type RiskValidation } from "./evaluate";
import { train, type RiskModel } from "./model";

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
