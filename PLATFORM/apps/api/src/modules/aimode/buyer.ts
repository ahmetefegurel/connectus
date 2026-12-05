// AI Mod (alıcı): tedarikçi karşılaştırma, tedarikçi denetimi, AI pazarlık.
// Sayılar ve olgular koddan gelir; model (Muse önce) yalnızca yorum, artı/eksi ve mesaj taslağı yazar. Model yoksa kurallar yazar.
import { and, avg, count, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { formatTL } from "@tedarikhub/shared";
import { organizations, priceTiers, products, reviews, rfqQuotes, rfqs } from "../../db/schema";
import type { DbOrTx } from "../../lib/core";
import { badRequest, forbidden, notFound } from "../../lib/core";
import { chatJson, type Llm } from "../ai/llm";
import { withAi } from "../ai/run";
import { DOC_LABEL } from "../docs/check";
import { fitFor, rankSellers, rfqText, rfqToRequest } from "../match/engine";
import { monthlyDemand } from "../match/filters";
import { loadSellers, relevantProducts, type LoadedSeller } from "../match/load";
import { CERT_LABEL, type CertCode } from "../match/types";

const cert = (c: string) => CERT_LABEL[c as CertCode] ?? c;
const pct = (bps: number | null) => (bps == null ? null : Math.round(bps / 100));

async function ownedRfq(db: DbOrTx, rfqId: string, buyerOrgId: string) {
  const rfq = await db.query.rfqs.findFirst({ where: eq(rfqs.id, rfqId) });
  if (!rfq) throw notFound("Teklif talebi");
  if (rfq.buyerOrgId !== buyerOrgId) throw forbidden();
  return rfq;
}

async function ratings(db: DbOrTx, orgIds: string[]) {
  if (!orgIds.length) return new Map<string, { avg: number; n: number }>();
  const rows = await db
    .select({ id: reviews.sellerOrgId, q: avg(reviews.ratingQuality), n: count() })
    .from(reviews)
    .where(inArray(reviews.sellerOrgId, orgIds))
    .groupBy(reviews.sellerOrgId);
  return new Map(rows.map((r) => [r.id, { avg: Math.round(Number(r.q) * 10) / 10, n: r.n }]));
}

// ═══════════════════ Karşılaştırma ═══════════════════
export interface CompareRow {
  id: string;
  name: string;
  city: string;
  score: number | null;
  rejectedReasons: string[];
  trustScore: number;
  verified: boolean;
  manufacturer: boolean;
  capacity: number | null;
  capacityRatio: number | null;
  moq: number | null;
  leadTimeDays: number | null;
  certsVerified: string[];
  certsDeclared: string[];
  capacityDocumented: boolean;
  completedOrders: number;
  responseRate: number | null;
  onTimeRate: number | null;
  rating: { avg: number; n: number } | null;
  offer: { unitPrice: number; leadTimeDays: number; total: number; note: string | null } | null;
}

const compareSchema = z.object({
  ozet: z.string().max(400),
  oneri: z.object({ id: z.string(), gerekce: z.string().max(300) }),
  tedarikciler: z.array(z.object({ id: z.string(), artilar: z.array(z.string().max(120)).max(3), eksiler: z.array(z.string().max(120)).max(3) })),
  sorulacaklar: z.array(z.string().max(160)).max(4),
});
export type ComparisonReport = z.infer<typeof compareSchema>;

function rowOf(s: LoadedSeller, rfq: typeof rfqs.$inferSelect, quote: typeof rfqQuotes.$inferSelect | undefined, rating: { avg: number; n: number } | undefined): CompareRow {
  const req = rfqToRequest(rfq);
  const fit = fitFor(req, s);
  const demand = monthlyDemand(req);
  const cap = s.m.fields;
  const declared = (cap.sertifikalar ?? []).filter((c) => c !== "DIGER");
  return {
    id: s.m.orgId,
    name: s.m.name,
    city: s.m.city,
    score: fit.score,
    rejectedReasons: fit.reasons,
    trustScore: s.trust.score,
    verified: s.m.identityVerified,
    manufacturer: Boolean(s.m.manufacturerBadge),
    capacity: cap.aylik_kapasite ?? null,
    capacityRatio: cap.aylik_kapasite && demand ? Math.round((cap.aylik_kapasite / demand) * 10) / 10 : null,
    moq: cap.moq ?? null,
    leadTimeDays: cap.termin_gun ?? null,
    certsVerified: declared.filter((c) => s.trust.verifiedDocs.includes(c)),
    certsDeclared: declared.filter((c) => !s.trust.verifiedDocs.includes(c)),
    capacityDocumented: s.trust.verifiedDocs.includes("KAPASITE_RAPORU"),
    completedOrders: s.org.completedOrderCount,
    responseRate: pct(s.org.responseRateBps),
    onTimeRate: pct(s.org.onTimeRateBps),
    rating: rating ?? null,
    offer: quote ? { unitPrice: quote.unitPrice, leadTimeDays: quote.leadTimeDays, total: quote.unitPrice * rfq.quantity, note: quote.note } : null,
  };
}

function factsOf(r: CompareRow, lead: number | null) {
  const f: string[] = [];
  if (r.offer) f.push(`Teklif: ${formatTL(r.offer.unitPrice)}/birim, ${r.offer.leadTimeDays} gün, toplam ${formatTL(r.offer.total)}`);
  if (r.score != null) f.push(`Eşleşme skoru ${r.score}/100`);
  if (r.rejectedReasons.length) f.push(`Talep şartlarını karşılamıyor: ${r.rejectedReasons.join("; ")}`);
  if (r.capacity != null) f.push(`Aylık kapasite ${r.capacity.toLocaleString("tr-TR")}${r.capacityRatio ? ` (talebin ${r.capacityRatio.toLocaleString("tr-TR")} katı)` : ""}${r.capacityDocumented ? ", raporla belgeli" : ", beyan"}`);
  if (r.leadTimeDays != null) f.push(`Olağan termin ${r.leadTimeDays} gün${lead ? ` (talep ${lead})` : ""}`);
  if (r.certsVerified.length) f.push(`Belgeyle doğrulanmış: ${r.certsVerified.map(cert).join(", ")}`);
  if (r.certsDeclared.length) f.push(`Yalnızca beyan: ${r.certsDeclared.map(cert).join(", ")}`);
  f.push(`Güven skoru ${r.trustScore}/100, firma ${r.verified ? "doğrulanmış" : "doğrulama bekliyor"}${r.manufacturer ? ", üretici rozeti" : ""}`);
  f.push(`${r.completedOrders} tamamlanan sipariş${r.onTimeRate != null ? `, zamanında teslim %${r.onTimeRate}` : ""}${r.rating ? `, kalite puanı ${r.rating.avg} (${r.rating.n} yorum)` : ""}`);
  return f;
}

export function ruleComparison(rows: CompareRow[], lead: number | null): ComparisonReport {
  const value = (r: CompareRow) => (r.rejectedReasons.length ? -100 : 0) + (r.score ?? 0) + r.trustScore / 5 + (r.offer ? 10 : 0);
  const best = [...rows].sort((a, b) => value(b) - value(a))[0]!;
  const cheapest = rows.filter((r) => r.offer).sort((a, b) => a.offer!.unitPrice - b.offer!.unitPrice)[0];
  return {
    ozet: `${rows.length} tedarikçi karşılaştırıldı. ${best.name} şartlara uyum, güven ve teklif dengesinde önde.${cheapest && cheapest.id !== best.id ? ` En düşük fiyat ${cheapest.name}'de (${formatTL(cheapest.offer!.unitPrice)}), ancak ${cheapest.rejectedReasons[0] ?? `güven skoru ${cheapest.trustScore}`}.` : ""}`,
    oneri: { id: best.id, gerekce: `${best.rejectedReasons.length ? "Diğerleri de şartları tam karşılamıyor; " : "Talep şartlarını karşılıyor; "}${best.certsVerified.length ? `${best.certsVerified.map(cert).join(", ")} belgeli` : `güven skoru ${best.trustScore}`}${best.offer ? `, teklifi ${formatTL(best.offer.unitPrice)}` : ""}.` },
    tedarikciler: rows.map((r) => {
      const artilar: string[] = [];
      const eksiler: string[] = [];
      if (r.offer && cheapest && r.id === cheapest.id) artilar.push("En düşük teklif");
      if (r.certsVerified.length) artilar.push(`${r.certsVerified.map(cert).join(", ")} belgeyle doğrulandı`);
      if (r.capacityRatio != null && r.capacityRatio >= 1.5 && r.capacityRatio <= 6) artilar.push(`Kapasite rahat (talebin ${r.capacityRatio} katı)`);
      if (r.onTimeRate != null && r.onTimeRate >= 95) artilar.push(`Zamanında teslim %${r.onTimeRate}`);
      if (r.rejectedReasons.length) eksiler.push(r.rejectedReasons[0]!);
      if (r.certsDeclared.length) eksiler.push(`${r.certsDeclared.map(cert).join(", ")} belgesi yüklenmemiş`);
      if (r.capacityRatio != null && r.capacityRatio < 1.5) eksiler.push(`Kapasite sınırda (talebin ${r.capacityRatio} katı)`);
      if (!r.verified) eksiler.push("Firma doğrulaması bekliyor");
      if (r.offer && lead && r.offer.leadTimeDays > lead) eksiler.push(`Teklif termini ${r.offer.leadTimeDays} gün, talep ${lead}`);
      return { id: r.id, artilar: artilar.slice(0, 3), eksiler: eksiler.slice(0, 3) };
    }),
    sorulacaklar: [
      "Numune süresi ve ücreti nedir; numune bedeli siparişten düşülür mü?",
      rows.some((r) => r.certsDeclared.length) ? "Beyan edilen belgelerin güncel kopyasını Al Götür'e yükler misiniz?" : "Ahşap türü masif mi, kaplama mı; kumaş/döşeme kartelası var mı?",
      "Paketleme ve sevkiyat (montajlı/demonte, palet) nasıl olacak?",
    ],
  };
}

export async function compareForRfq(db: DbOrTx, llm: Llm | null, buyerOrgId: string, rfqId: string, orgIds?: string[]) {
  const rfq = await ownedRfq(db, rfqId, buyerOrgId);
  const quotes = await db.select().from(rfqQuotes).where(eq(rfqQuotes.rfqId, rfq.id));
  let ids = orgIds?.length ? orgIds : quotes.map((q) => q.sellerOrgId);
  if (ids.length < 3) {
    const { matches } = await rankSellers(db, null, buyerOrgId, rfqToRequest(rfq), rfqText(rfq), { explain: false, limit: 5 });
    for (const m of matches) if (ids.length < 3 && !ids.includes(m.orgId)) ids = [...ids, m.orgId];
  }
  if (!ids.length) throw badRequest("NO_SUPPLIERS", "Karşılaştırılacak tedarikçi yok");
  const sellers = await loadSellers(db, { onlyOrgIds: ids.slice(0, 4), queryText: rfqText(rfq) });
  const rate = await ratings(db, sellers.map((s) => s.m.orgId));
  const rows = sellers.map((s) => rowOf(s, rfq, quotes.find((q) => q.sellerOrgId === s.m.orgId), rate.get(s.m.orgId)));
  rows.sort((a, b) => Number(Boolean(b.offer)) - Number(Boolean(a.offer)) || (b.score ?? -1) - (a.score ?? -1));
  const lead = rfqToRequest(rfq).leadTimeDays;
  const { result, source } = await withAi(db, llm, "SUPPLIER_COMPARE", buyerOrgId, {
    input: { rfqId, ids: rows.map((r) => r.id) },
    model: async (m) => {
      const out = await chatJson(m, compareSchema, "supplier_compare", [
        {
          role: "system",
          content: `Mobilya/hırdavat alıcısına tedarikçileri karşılaştır. YALNIZCA verilen olguları kullan, sayı uydurma. Şartları karşılamayanı önerme
(hepsi karşılamıyorsa en yakını öner ve nedenini yaz). "oneri.id" verilen id'lerden biri olmalı. Kısa, net Türkçe.`,
        },
        { role: "user", content: `<talep>${rfq.title} · ${rfq.quantity} ${rfq.unit}${rfq.deliveryCity ? ` · ${rfq.deliveryCity}` : ""}${rfq.specs?.certifications?.length ? ` · belge: ${rfq.specs.certifications.join(", ")}` : ""}${lead ? ` · ${lead} gün` : ""}</talep>\n<tedarikciler>\n${rows.map((r) => `id=${r.id} · ${r.name}\n- ${factsOf(r, lead).join("\n- ")}`).join("\n\n")}\n</tedarikciler>` },
      ]);
      if (!rows.some((r) => r.id === out.oneri.id)) throw new Error("Model geçersiz tedarikçi önerdi");
      return out;
    },
    rule: () => ruleComparison(rows, lead),
  });
  return { rfq: { id: rfq.id, title: rfq.title, quantity: rfq.quantity, unit: rfq.unit }, rows, report: result, source };
}

// ═══════════════════ Tedarikçi denetimi ═══════════════════
const vetSchema = z.object({
  degerlendirme: z.string().max(500).describe("3-4 cümlelik genel değerlendirme"),
  riskler: z.array(z.string().max(160)).max(4),
  sorulacaklar: z.array(z.string().max(160)).max(4),
});

export async function vetSupplier(db: DbOrTx, llm: Llm | null, buyerOrgId: string, sellerOrgId: string) {
  const [s] = await loadSellers(db, { onlyOrgIds: [sellerOrgId] });
  if (!s) throw notFound("Tedarikçi");
  const rate = (await ratings(db, [sellerOrgId])).get(sellerOrgId) ?? null;
  const docs = s.docs.map((d) => ({
    id: d.id,
    label: DOC_LABEL[d.docType] ?? d.docType,
    docType: d.docType,
    verdict: d.consistency.verdict,
    validUntil: (d.extract.validUntil as string | null) ?? null,
    source: d.source,
    rules: d.consistency.rules,
  }));
  const org = s.org;
  const checks: { label: string; status: "ok" | "warn" | "bad"; detail: string }[] = [
    { label: "Firma kimliği (GİB, vergi no)", status: org.verificationStatus === "VERIFIED" ? "ok" : org.verificationStatus === "PENDING" ? "warn" : "bad", detail: org.verificationStatus === "VERIFIED" ? `Doğrulandı${org.verificationMethod === "FIELD_VISIT" ? " (saha ziyareti)" : org.verificationMethod === "VIDEO_CALL" ? " (görüntülü görüşme)" : ""}` : "Doğrulama bekliyor" },
    { label: "Üretici rozeti", status: org.manufacturerBadge ? "ok" : "warn", detail: org.manufacturerBadge ? "Fabrika/atölye yerinde görüldü" : org.sellerKind === "WHOLESALER" ? "Toptancı (üretici değil)" : "Rozet yok" },
    ...(s.m.fields.sertifikalar ?? [])
      .filter((c) => c !== "DIGER")
      .map((c) => ({ label: `${cert(c)} belgesi`, status: (s.trust.verifiedDocs.includes(c) ? "ok" : "warn") as "ok" | "warn", detail: s.trust.verifiedDocs.includes(c) ? "Belge yüklendi, AI kontrolünden geçti" : "Yalnızca beyan, belge yüklenmemiş" })),
    { label: "Kapasite", status: s.trust.verifiedDocs.includes("KAPASITE_RAPORU") ? "ok" : s.m.fields.aylik_kapasite ? "warn" : "bad", detail: s.m.fields.aylik_kapasite ? `Aylık ${s.m.fields.aylik_kapasite.toLocaleString("tr-TR")} adet${s.trust.verifiedDocs.includes("KAPASITE_RAPORU") ? ", raporla belgeli" : ", beyan"}` : "Beyan yok" },
    ...docs.filter((d) => d.verdict === "tutarsiz").map((d) => ({ label: d.label, status: "bad" as const, detail: d.rules.filter((r) => r.status === "kaldi").map((r) => r.detail).join("; ") || "Kurallardan geçemedi" })),
    { label: "Platform geçmişi", status: org.completedOrderCount >= 10 ? "ok" : "warn", detail: `${org.completedOrderCount} tamamlanan sipariş${org.onTimeRateBps != null ? `, zamanında teslim %${pct(org.onTimeRateBps)}` : ""}${rate ? `, kalite ${rate.avg}/5 (${rate.n} yorum)` : ""}` },
  ];
  const facts = checks.map((c) => `${c.label}: ${c.detail} [${c.status}]`);
  const { result, source } = await withAi(db, llm, "SUPPLIER_VET", buyerOrgId, {
    input: { sellerOrgId },
    model: (m) =>
      chatJson(m, vetSchema, "supplier_vet", [
        { role: "system", content: "Mobilya/hırdavat alıcısı için bir tedarikçiyi denetle. YALNIZCA verilen kontrol sonuçlarını kullan; olmayan bilgiyi uydurma. Riskleri ve alıcının sorması gerekenleri yaz. Kısa, net Türkçe." },
        { role: "user", content: `<tedarikci>${org.legalName} · ${org.city}${org.district ? ` / ${org.district}` : ""} · güven skoru ${s.trust.score}/100</tedarikci>\n<kontroller>\n- ${facts.join("\n- ")}\n</kontroller>` },
      ]),
    rule: () => ({
      degerlendirme: `${org.legalName} güven skoru ${s.trust.score}/100. ${checks.filter((c) => c.status === "ok").length} kontrol olumlu, ${checks.filter((c) => c.status !== "ok").length} kontrol dikkat istiyor.${s.trust.verifiedDocs.length ? ` Belgeyle doğrulanan: ${s.trust.verifiedDocs.map((d) => DOC_LABEL[d] ?? d).join(", ")}.` : " Henüz AI kontrolünden geçmiş belge yok."}`,
      riskler: checks.filter((c) => c.status !== "ok").map((c) => `${c.label}: ${c.detail}`).slice(0, 4),
      sorulacaklar: [
        ...checks.filter((c) => c.status === "warn" && /belgesi/.test(c.label)).map((c) => `${c.label.replace(" belgesi", "")} belgenizi yükler misiniz?`).slice(0, 2),
        "Numune gönderebilir misiniz, ücreti ve süresi nedir?",
        "Fabrikayı/atölyeyi görüntülü görüşmeyle gösterebilir misiniz?",
      ].slice(0, 4),
    }),
  });
  return {
    seller: { id: org.id, name: org.legalName, city: org.city, district: org.district, manufacturerBadge: org.manufacturerBadge, sellerKind: org.sellerKind, verificationStatus: org.verificationStatus },
    trust: s.trust,
    capability: s.m.fields,
    checks,
    docs,
    rating: rate,
    report: result,
    source,
  };
}

// ═══════════════════ AI pazarlık ═══════════════════
const negotiateSchema = z.object({
  mesaj: z.string().max(700).describe("Satıcıya gönderilecek kibar, net Türkçe karşı teklif mesajı (en fazla 5 cümle)"),
  taktik: z.array(z.string().max(160)).max(3),
});

export async function negotiateQuote(db: DbOrTx, llm: Llm | null, buyerOrgId: string, rfqId: string, quoteId: string) {
  const rfq = await ownedRfq(db, rfqId, buyerOrgId);
  const quotes = await db.select().from(rfqQuotes).where(eq(rfqQuotes.rfqId, rfq.id));
  const q = quotes.find((x) => x.id === quoteId);
  if (!q) throw notFound("Teklif");
  const seller = (await db.query.organizations.findFirst({ where: eq(organizations.id, q.sellerOrgId) }))!;
  const others = quotes.filter((x) => x.id !== q.id).map((x) => x.unitPrice);
  // Satıcının kataloğundaki fiyat merdiveni: aynı üründe (ya da aynı kategoride) bu miktarın kademe fiyatı
  let tierPrice: number | null = null;
  let tierNote: string | null = null;
  const prodIds = q.productId
    ? [q.productId]
    : rfq.categoryId
      ? (await db.select({ id: products.id }).from(products).where(and(eq(products.sellerOrgId, q.sellerOrgId), eq(products.categoryId, rfq.categoryId)))).map((p) => p.id)
      : [];
  if (prodIds.length) {
    const all = await db.select().from(products).where(inArray(products.id, prodIds));
    const prods = q.productId ? all : relevantProducts(rfq, all);
    const tiers = await db.select().from(priceTiers).where(inArray(priceTiers.productId, prodIds));
    for (const p of prods) {
      const packs = Math.ceil(rfq.quantity / p.piecesPerPack);
      const t = tiers.filter((x) => x.productId === p.id && x.minPacks <= packs).sort((a, b) => b.minPacks - a.minPacks)[0];
      // Teklifin yarısından ucuz kademe başka bir ürün demektir; koz olarak kullanılmaz
      if (t && t.unitPrice >= q.unitPrice * 0.5 && t.unitPrice <= q.unitPrice * 1.6 && (tierPrice == null || t.unitPrice < tierPrice)) {
        tierPrice = t.unitPrice;
        tierNote = `${p.title}: ${packs} paket için katalog kademe fiyatı ${formatTL(t.unitPrice)}`;
      }
    }
  }
  const target = rfq.targetUnitPrice;
  // Satıcının kabul etmesi zor sınır: teklifin %10 altı
  const floor = Math.round((q.unitPrice * 0.9) / 100) * 100;
  const candidates = [target, others.length ? Math.min(...others) : null, tierPrice].filter((x): x is number => x != null && x < q.unitPrice);
  const counter = candidates.length ? Math.max(Math.round(Math.max(...candidates) / 100) * 100, Math.round(q.unitPrice * 0.9 / 100) * 100) : Math.round((q.unitPrice * 0.95) / 100) * 100;
  const gap = q.unitPrice - counter;
  const levers: string[] = [];
  if (tierPrice && tierPrice < q.unitPrice) levers.push(`Kataloğunuzda bu miktar için ${formatTL(tierPrice)} kademesi var`);
  if (others.length && Math.min(...others) < q.unitPrice) levers.push(`Elimizde ${formatTL(Math.min(...others))} birim fiyatlı başka teklif var`);
  if (target && target < q.unitPrice) levers.push(`Bütçemiz birim başı ${formatTL(target)}`);
  levers.push("Termini birkaç gün esnetebiliriz");
  const facts = {
    talep: `${rfq.title}, ${rfq.quantity} ${rfq.unit}`,
    teklif: `${formatTL(q.unitPrice)}/birim, ${q.leadTimeDays} gün`,
    karsi_teklif: `${formatTL(counter)}/birim (toplam fark ${formatTL(gap * rfq.quantity)})`,
    kozlar: levers,
  };
  const { result, source } = await withAi(db, llm, "NEGOTIATE", buyerOrgId, {
    input: { rfqId, quoteId },
    model: (m) =>
      chatJson(m, negotiateSchema, "negotiate", [
        { role: "system", content: `Alıcı adına satıcıya karşı teklif mesajı yaz. YALNIZCA verilen sayıları kullan, yeni fiyat uydurma. Kibar ve esnaf diliyle profesyonel ol.
Telefon, IBAN, platform dışı ödeme önerme; ödemenin platform üzerinden, teslim onayıyla yapılacağını söyleyebilirsin. Güvence ya da garanti vaat etme.` },
        { role: "user", content: `<satici>${seller.legalName}</satici>\n<olgular>${JSON.stringify(facts)}</olgular>` },
      ]),
    rule: () => ({
      mesaj: `Merhaba, teklifiniz için teşekkürler. ${rfq.quantity.toLocaleString("tr-TR")} ${rfq.unit} için birim fiyatı ${formatTL(counter)} yapabilirseniz siparişi sizinle ilerletmek istiyoruz. ${levers[0] ? `${levers[0]}.` : ""} Ödemeyi Al Götür üzerinden yapacağız, teslim onayından sonra size aktarılır; uygun görürseniz teklifinizi güncelleyebilir misiniz?`,
      taktik: ["Önce fiyatı, sonra termini konuşun; ikisini birden istemeyin", `${formatTL(floor)} altına inmeyin: teklifin %10'undan fazla indirim gerçekçi değil`, "Numune onayı sonrası siparişi bölebileceğinizi söyleyin"],
    }),
  });
  return {
    quote: { id: q.id, unitPrice: q.unitPrice, leadTimeDays: q.leadTimeDays, sellerOrgId: q.sellerOrgId, productId: q.productId, sellerName: seller.legalName },
    rfq: { id: rfq.id, title: rfq.title, quantity: rfq.quantity, unit: rfq.unit, targetUnitPrice: target },
    numbers: { counter, gap, savingTotal: gap * rfq.quantity, floor, tierPrice, tierNote, bestOther: others.length ? Math.min(...others) : null },
    levers,
    report: result,
    source,
  };
}
