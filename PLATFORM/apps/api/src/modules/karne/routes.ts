import { asc, eq } from "drizzle-orm";
import { hasConsent, orgsWithConsent } from "../consent/service";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../../app";
import { conversations, messages, organizations, products, tradeConversations } from "../../db/schema";
import { forbidden, notFound } from "../../lib/core";
import { track } from "../ai/run";
import { emptyCard, rankSellers, tipsFor } from "./engine";
import { evaluate } from "./evaluate";
import { parseIntent, PRIORITIES } from "./intent";
import { METRIC_LABEL, METRICS, signals } from "./score";
import { candidates, loadCatalog, loadKnowledge } from "./service";
import { validate } from "./validate";
import { FAMILY_LABEL, familyOf } from "./vocab";

/**
 * Satıcı karnesi ve akıllı satıcı eşleştirme (ConnectUs talep eşleştirmesinden ayrı: o kabiliyet/belgeye, bu pazarlık davranışına bakar): alıcı ne istediğini kendi diliyle yazar, sistem geçmiş ticari sohbetlerden çıkardığı satıcı
 * karnelerine göre uygun satıcıları sıralar, nedenini ve risklerini söyler, satıcıya ilk mesajı hazırlar.
 */
export async function karneRoutes(app: FastifyInstance) {
  const { db } = app.ctx;

  app.post("/karne/eslestir", { preHandler: requireAuth }, async (req) => {
    const { text } = z.object({ text: z.string().trim().min(3).max(500) }).parse(req.body);
    const llm = app.ctx.llm;
    const intent = llm && !("isMock" in llm) ? await track(db, llm, "KARNE_INTENT", req.user.orgId, () => parseIntent(llm, text), { input: { text } }) : await parseIntent(llm, text);
    const [cat, know] = await Promise.all([loadCatalog(db), loadKnowledge(db)]);
    const { family, offers, baseline } = candidates(cat, intent);
    const ranked = rankSellers({ ...intent, family }, offers, know.cards, know.stats);
    const name = new Map(offers.map((o) => [o.sellerOrgId, o.sellerName]));
    return {
      intent: {
        ...intent,
        family,
        familyLabel: family ? FAMILY_LABEL[family] : null,
        priorityLabels: intent.priorities.map((p) => PRIORITIES[p].label),
        topWeights: METRICS.map((m) => ({ metric: m, title: METRIC_LABEL[m].title, weight: intent.weights[m] }))
          .sort((a, b) => b.weight - a.weight)
          .slice(0, 4),
      },
      results: ranked.slice(0, 8),
      baseline: baseline.slice(0, 5).map((id, i) => ({ rank: i + 1, sellerOrgId: id, sellerName: name.get(id) ?? "", routerRank: ranked.findIndex((r) => r.offer.sellerOrgId === id) + 1 })),
      tips: tipsFor({ ...intent, family }, know.stats),
      data: { conversations: know.rows, synthetic: know.synthetic, sellers: know.cards.size },
      disclosure:
        "Sıralama yalnızca bu satıcılarla yapılan geçmiş pazarlık ve siparişlerden çıkan göstergelere dayanır (anlaşma, sorunsuz teslim, termin, yanıt hızı, pazarlık, çözüm üretme, çeşitlilik, büyük sipariş, platform içi güven, fiyat). Ağırlıklar isteğinizden belirlenir. Üyelik paketi bu sıralamayı etkilemez.",
    };
  });

  app.get("/karne/degerlendirme", { preHandler: requireAuth }, async () => evaluate(db));

  /** Bağımsız doğrulama: zaman bölmeli tahmin testi + duyarlılık analizi */
  app.get("/karne/dogrulama", { preHandler: requireAuth }, async () => validate(db));

  app.get("/karne/metrikler", async () => ({
    metrics: METRICS.map((m) => ({ metric: m, ...METRIC_LABEL[m] })),
    priorities: Object.entries(PRIORITIES).map(([key, p]) => ({ key, label: p.label, weights: p.w })),
  }));

  /** Kanıt paneli: satıcının karnesi ve dönüm noktası örnekleri */
  app.get<{ Params: { id: string } }>("/karne/satici/:id", { preHandler: requireAuth }, async (req) => {
    const id = z.uuid().parse(req.params.id);
    const know = await loadKnowledge(db);
    const card = know.cards.get(id) ?? emptyCard(id, know.stats);
    const rows = await db
      .select({ messages: tradeConversations.messages, outcome: tradeConversations.outcome, turningPoint: tradeConversations.turningPoint, productTitle: tradeConversations.productTitle, quantity: tradeConversations.quantity, startedAt: tradeConversations.startedAt })
      .from(tradeConversations)
      .where(eq(tradeConversations.sellerOrgId, id));
    // Her sonuç türünden bir örnek: dönüm noktası ve öncesindeki 2 mesaj (alıcı kimliği yok)
    const examples = (["COMPLETED", "RETURNED", "NO_DEAL"] as const).flatMap((o) => {
      const r = rows.find((x) => x.outcome === o && x.messages.length > 2);
      return r
        ? [{ outcome: o, productTitle: r.productTitle, quantity: r.quantity, excerpt: r.messages.slice(Math.max(0, r.turningPoint - 2), r.turningPoint + 1).map((m) => ({ from: m.from, text: m.text })) }]
        : [];
    });
    const outcomes = rows.reduce<Record<string, number>>((m, r) => ((m[r.outcome] = (m[r.outcome] ?? 0) + 1), m), {});
    return {
      card,
      avg: know.stats.avg,
      labels: METRIC_LABEL,
      outcomes,
      families: Object.entries(card.families).map(([f, v]) => ({ family: f, label: FAMILY_LABEL[f as keyof typeof FAMILY_LABEL], ...v })),
      examples,
    };
  });

  /** Canlı sohbette B + C: satıcı riski ve sıradaki adım önerileri (yalnızca alıcı tarafına) */
  app.get<{ Params: { id: string } }>("/conversations/:id/karne", { preHandler: requireAuth }, async (req) => {
    const convId = z.uuid().parse(req.params.id);
    const [conv] = await db
      .select({ id: conversations.id, buyerOrgId: conversations.buyerOrgId, sellerOrgId: conversations.sellerOrgId, productTitle: products.title, sellerName: organizations.legalName })
      .from(conversations)
      .innerJoin(organizations, eq(conversations.sellerOrgId, organizations.id))
      .leftJoin(products, eq(conversations.productId, products.id))
      .where(eq(conversations.id, convId));
    if (!conv) throw notFound("Sohbet");
    if (conv.buyerOrgId !== req.user.orgId && conv.sellerOrgId !== req.user.orgId) throw forbidden();
    if (conv.buyerOrgId !== req.user.orgId) return { available: false };
    // Yazışma analizi açık rızaya bağlı ve her iki tarafın rızası aranır (Açık Rıza Metni md. 2)
    const [mine, sellerOk] = await Promise.all([hasConsent(db, req.user.userId, "sohbet_analizi"), orgsWithConsent(db, "sohbet_analizi", [conv.sellerOrgId])]);
    if (!mine || !sellerOk.has(conv.sellerOrgId)) return { available: false, consent: { mine, other: sellerOk.has(conv.sellerOrgId) } };

    const know = await loadKnowledge(db);
    const card = know.cards.get(conv.sellerOrgId);
    const msgs = await db.select({ senderOrgId: messages.senderOrgId, body: messages.body, createdAt: messages.createdAt }).from(messages).where(eq(messages.conversationId, conv.id)).orderBy(asc(messages.createdAt));
    const t0 = msgs[0]?.createdAt.getTime() ?? Date.now();
    const family = familyOf(conv.productTitle ?? "") ?? null;
    const live = signals({
      sellerOrgId: conv.sellerOrgId,
      family: family ?? "",
      productTitle: conv.productTitle ?? "",
      quantity: 0,
      unitPrice: 0,
      messages: msgs.map((m) => ({ from: m.senderOrgId === conv.sellerOrgId ? "seller" : "buyer", at: Math.round((m.createdAt.getTime() - t0) / 60_000), text: m.body })),
      facts: { ordered: false, promisedDays: null, deliveredDays: null, returned: false },
    });
    const sellerQuoted = msgs.some((m) => m.senderOrgId === conv.sellerOrgId && /\d+([.,]\d+)?\s*(tl|₺|lira)|\bfiyat/i.test(m.body));
    const fam = family ? know.stats.family[family] : undefined;

    const risks: { level: string; text: string }[] = [];
    if (live.offPlatform) risks.push({ level: "yuksek", text: "Satıcı bu sohbette platform dışına (WhatsApp/elden ödeme) yönlendirdi. Platform dışı ödemeler teslim onayı ve iade sürecinin dışında kalır." });
    if (card) {
      if (card.notes.offPlatform >= 2 && card.metrics.guven.value < know.stats.avg.guven - 0.04) risks.push({ level: "orta", text: `Bu satıcı geçmiş ${card.notes.offPlatform} sohbette platform dışına yönlendirme yapmış.` });
      if (card.metrics.termin.value < know.stats.avg.termin - 0.06 && card.notes.late >= 2) risks.push({ level: "orta", text: `Gecikmeli teslim oranı %${Math.round((1 - card.metrics.termin.value) * 100)}; termini siparişe yazdırın.` });
      if (card.metrics.sorunsuz.value < know.stats.avg.sorunsuz - 0.03 && card.notes.returns >= 2) risks.push({ level: "orta", text: `${card.notes.returns} siparişte iade/itiraz açılmış; numune isteyin.` });
    }
    const next: string[] = [];
    if (!sellerQuoted) next.push("Adet, birim fiyat (KDV hariç/dahil) ve termini yazılı isteyin.");
    if (!live.specCare && family) next.push(`Ölçü ve teknik detayı yazılı teyit ettirin${fam && fam.returnWithoutSpec > fam.returnWithSpec ? ` (bu ailede teyitsiz siparişlerde iade %${Math.round(fam.returnWithoutSpec * 100)}, teyitlide %${Math.round(fam.returnWithSpec * 100)})` : ""}.`);
    if (sellerQuoted && !live.counter && fam && fam.avgDiscount > 0.01) next.push(`Karşı teklif deneyin: benzer pazarlıklarda ortalama %${Math.round(fam.avgDiscount * 100)} indirim yapılmış.`);
    if (card && card.metrics.yaraticilik.value >= 0.6 && card.notes.alternatives > 0) next.push("Stok/adet sorunu çıkarsa parti bölme ya da muadil isteyin; bu satıcı geçmişte çözüm üretmiş.");
    next.push("Anlaşınca siparişi platformdan verin: ödeme, teslim onayınızdan sonra satıcıya geçer.");
    return {
      available: true,
      seller: conv.sellerName,
      summary: card ? { conversations: card.conversations, newSeller: card.newSeller, top: METRICS.filter((m) => card.metrics[m].value > know.stats.avg[m] + 0.04 && card.metrics[m].n > 0).slice(0, 3).map((m) => METRIC_LABEL[m].title) } : null,
      risks,
      next: next.slice(0, 4),
    };
  });
}
