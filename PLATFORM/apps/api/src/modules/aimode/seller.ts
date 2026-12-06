// Üretici AI Asistanı: fırsatlar (bana uygun talepler), profil ve güven (G'yi artıracak adımlar), teklif asistanı (fiyat aralığı + not).
// Hesaplar koddadır; teklif notunu model (Muse önce) yazar, yoksa kalıp.
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { formatTL } from "@tedarikhub/shared";
import { organizations, priceTiers, products, rfqQuotes, rfqs } from "../../db/schema";
import type { DbOrTx } from "../../lib/core";
import { notFound } from "../../lib/core";
import { chatJson, type Llm } from "../ai/llm";
import { withAi } from "../ai/run";
import { maskName } from "../rfq/routes";
import { fitFor, rfqToRequest } from "../match/engine";
import { loadSellers, relevantProducts } from "../match/load";
import { TRUST_WEIGHTS } from "../match/trust";
import { CERT_LABEL, type CertCode } from "../match/types";
import { FIELD_LABEL, missingRequired } from "../profile/fields";

const cert = (c: string) => CERT_LABEL[c as CertCode] ?? c;

export async function opportunities(db: DbOrTx, orgId: string) {
  const [me] = await loadSellers(db, { onlyOrgIds: [orgId] });
  if (!me) throw notFound("Satıcı");
  const open = await db.select({ rfq: rfqs, buyerName: organizations.legalName, buyerCity: organizations.city }).from(rfqs).innerJoin(organizations, eq(organizations.id, rfqs.buyerOrgId)).where(eq(rfqs.status, "OPEN")).orderBy(desc(rfqs.createdAt));
  const mine = open.length ? await db.select({ rfqId: rfqQuotes.rfqId }).from(rfqQuotes).where(and(eq(rfqQuotes.sellerOrgId, orgId), inArray(rfqQuotes.rfqId, open.map((o) => o.rfq.id)))) : [];
  const items = open.map(({ rfq, buyerName, buyerCity }) => {
    const fit = fitFor(rfqToRequest(rfq), me);
    return {
      id: rfq.id,
      title: rfq.title,
      quantity: rfq.quantity,
      unit: rfq.unit,
      deliveryCity: rfq.deliveryCity,
      neededBy: rfq.neededBy,
      targetUnitPrice: rfq.targetUnitPrice,
      buyer: { masked: maskName(buyerName), city: buyerCity },
      certifications: rfq.specs?.certifications ?? [],
      quoted: mine.some((m) => m.rfqId === rfq.id),
      fit,
    };
  });
  const fitting = items.filter((i) => i.fit.pass).sort((a, b) => (b.fit.score ?? 0) - (a.fit.score ?? 0));
  const near = items.filter((i) => !i.fit.pass && i.fit.reasons.length === 1 && !/Ürün grubu|kategoride/.test(i.fit.reasons[0]!));
  return { fitting, near, total: items.length, trustScore: me.trust.score };
}

export async function profileHealth(db: DbOrTx, orgId: string) {
  const [me] = await loadSellers(db, { onlyOrgIds: [orgId] });
  if (!me) throw notFound("Satıcı");
  const t = me.trust;
  const declared = Object.keys(me.org.capability ?? {});
  const capMissing = missingRequired(me.org.capability ?? {});
  const actions: { title: string; detail: string; gain: number; href: string }[] = [];
  if (capMissing.length)
    actions.push({ title: "Profil asistanıyla üretim bilgilerini tamamla", detail: `Eksik: ${capMissing.map((k) => FIELD_LABEL[k]).join(", ")}. Alıcı talepleri bu bilgilere göre size eşleşir.`, gain: Math.round(TRUST_WEIGHTS.doluluk * (1 - t.parts.doluluk) * 100), href: "/satici/profil-ai" });
  const unbacked = t.declaredCerts.filter((c) => c !== "DIGER" && !t.verifiedDocs.includes(c));
  if (unbacked.length)
    actions.push({ title: `${unbacked.map(cert).join(", ")} belgeni yükle`, detail: "Beyan ettiğin belge AI kontrolünden geçince alıcı ekranında yeşil rozet çıkar.", gain: Math.round(TRUST_WEIGHTS.sertifika * (1 - t.parts.sertifika) * 100 + (t.docs.length ? 0 : TRUST_WEIGHTS.tutarlilik * 100)), href: "/satici/profil-ai" });
  else if (!t.docs.length) actions.push({ title: "Bir belge yükle (E1, TSE, ISO 9001 ya da kapasite raporu)", detail: "Belge-beyan tutarlılığı güven skorunun %30'u.", gain: Math.round(TRUST_WEIGHTS.tutarlilik * 100), href: "/satici/profil-ai" });
  const bad = t.docs.filter((d) => d.verdict === "tutarsiz");
  if (bad.length) actions.push({ title: "Tutarsız bulunan belgeyi yenile", detail: `${bad.length} belge kurallardan geçemedi; tutarlılık puanını düşürüyor.`, gain: Math.round(TRUST_WEIGHTS.tutarlilik * (1 - t.parts.tutarlilik) * 100), href: "/satici/profil-ai" });
  if (me.org.verificationStatus !== "VERIFIED") actions.push({ title: "Firma doğrulamasını tamamla", detail: "Saha ziyareti ya da görüntülü görüşmeyle doğrulanınca kimlik bileşeni tam puan olur.", gain: Math.round(TRUST_WEIGHTS.kimlik * 0.6 * 100), href: "/satici/ayarlar" });
  if (!t.verifiedDocs.includes("KAPASITE_RAPORU")) actions.push({ title: "Kapasite raporu yükle", detail: "Karşılaştırma ekranında kapasiten beyan yerine 'belgeli' görünür.", gain: 0, href: "/satici/profil-ai" });
  actions.sort((a, b) => b.gain - a.gain);
  // Son 30 gündeki açık taleplerde neden elendiğin
  const opp = await opportunities(db, orgId);
  const counts = new Map<string, number>();
  for (const i of [...opp.near]) for (const r of i.fit.reasons) {
    const key = r.replace(/\d[\d.]*/g, "…").replace(/\(.*\)/, "").trim();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return {
    name: me.org.legalName,
    trust: t,
    potential: Math.min(100, t.score + actions.reduce((s, a) => s + a.gain, 0)),
    capabilityDeclared: declared,
    missing: capMissing,
    actions,
    rejections: [...counts.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count).slice(0, 5),
    stats: { fitting: opp.fitting.length, near: opp.near.length, open: opp.total },
  };
}

const noteSchema = z.object({ not: z.string().max(500).describe("Teklife eklenecek 2-3 cümlelik Türkçe not") });

export async function suggestOffer(db: DbOrTx, llm: Llm | null, orgId: string, rfqId: string) {
  const rfq = await db.query.rfqs.findFirst({ where: eq(rfqs.id, rfqId) });
  if (!rfq) throw notFound("Teklif talebi");
  // GET /rfqs/:id ile aynı kural: kapanmış talebi yalnızca teklif vermiş satıcı görür
  if (rfq.status !== "OPEN") {
    const quoted = await db.query.rfqQuotes.findFirst({ where: and(eq(rfqQuotes.rfqId, rfq.id), eq(rfqQuotes.sellerOrgId, orgId)) });
    if (!quoted) throw notFound("Teklif talebi");
  }
  const [me] = await loadSellers(db, { onlyOrgIds: [orgId] });
  if (!me) throw notFound("Satıcı");
  const req = rfqToRequest(rfq);
  const fit = fitFor(req, me);
  // Kendi kataloğum: aynı kategorideki ürünlerimin bu miktardaki kademe fiyatı
  const mine = await db.select().from(products).where(and(eq(products.sellerOrgId, orgId), ne(products.status, "PASSIVE")));
  const myProds = relevantProducts(rfq, mine).slice(0, 5);
  const tiers = myProds.length ? await db.select().from(priceTiers).where(inArray(priceTiers.productId, myProds.map((p) => p.id))) : [];
  let catalog: { productId: string; title: string; unitPrice: number; packs: number } | null = null;
  for (const p of myProds) {
    const packs = Math.ceil(rfq.quantity / p.piecesPerPack);
    const t = tiers.filter((x) => x.productId === p.id && x.minPacks <= packs).sort((a, b) => b.minPacks - a.minPacks)[0];
    if (t && (!catalog || t.unitPrice < catalog.unitPrice)) catalog = { productId: p.id, title: p.title, unitPrice: t.unitPrice, packs };
  }
  // Piyasa: aynı kategorideki diğer taleplere verilmiş teklifler (bu talebe verilenler kapalı zarf, gösterilmez)
  const peerRfqs = rfq.categoryId ? await db.select({ id: rfqs.id }).from(rfqs).where(and(eq(rfqs.categoryId, rfq.categoryId), ne(rfqs.id, rfq.id))) : [];
  const peer = peerRfqs.length ? (await db.select({ p: rfqQuotes.unitPrice }).from(rfqQuotes).where(and(inArray(rfqQuotes.rfqId, peerRfqs.map((r) => r.id)), ne(rfqQuotes.sellerOrgId, orgId)))).map((x) => x.p) : [];
  const sorted = [...peer].sort((a, b) => a - b);
  const band = sorted.length ? { min: sorted[0]!, median: sorted[Math.floor(sorted.length / 2)]!, max: sorted[sorted.length - 1]!, n: sorted.length } : null;
  const target = rfq.targetUnitPrice;
  const anchors = [catalog?.unitPrice, band?.median, target].filter((x): x is number => x != null);
  const round = (x: number) => (x >= 10_000 ? Math.round(x / 500) * 500 : Math.round(x));
  const suggested = anchors.length
    ? (() => {
        const low = round(Math.max(Math.min(...anchors) * 0.97, catalog ? catalog.unitPrice * 0.9 : 0));
        const high = round(catalog?.unitPrice ?? Math.max(...anchors));
        return { low: Math.min(low, high), high: Math.max(low, high) };
      })()
    : null;
  const own = me.m.fields.termin_gun ?? null;
  const want = req.leadTimeDays;
  const leadNote =
    own == null ? "Profilinde termin yok; teklifte net bir gün ver." : want == null ? `Olağan terminin ${own} gün.` : own <= want ? `Olağan terminin ${own} gün, talep ${want} gün: ${want - own} gün payın var.` : `Olağan terminin ${own} gün, talep ${want} gün: ${own - want} gün açık var; parçalı teslim öner.`;
  const cap = me.m.fields.aylik_kapasite;
  const capacityNote = cap ? `Bu iş aylık kapasitenin %${Math.round((rfq.quantity / cap) * 100)}'ini kullanır.` : "Kapasite beyan etmediğin için oran hesaplanamadı.";
  const certs = (me.m.fields.sertifikalar ?? []).filter((c) => req.certifications.includes(c));
  const facts = [
    `Talep: ${rfq.title}, ${rfq.quantity} ${rfq.unit}${rfq.deliveryCity ? `, ${rfq.deliveryCity}` : ""}`,
    suggested ? `Önerilen fiyat aralığı ${formatTL(suggested.low)}–${formatTL(suggested.high)}` : null,
    certs.length ? `İstenen belgeler bizde var: ${certs.map(cert).join(", ")}${certs.every((c) => me.trust.verifiedDocs.includes(c)) ? " (Al Götür'de doğrulandı)" : ""}` : null,
    own != null ? `Termin ${own} gün` : null,
    catalog ? `İlgili ürün: ${catalog.title}` : null,
  ].filter(Boolean) as string[];
  const { result, source } = await withAi(db, llm, "OFFER_SUGGEST", orgId, {
    input: { rfqId },
    model: (m) =>
      chatJson(m, noteSchema, "offer_note", [
        { role: "system", content: "Mobilya/hırdavat üreticisi adına teklif notu yaz. YALNIZCA verilen olguları kullan; fiyatı nota yazma (fiyat ayrı alanda). Numune, paketleme ve belge vurgusu yapabilirsin. Telefon/IBAN yazma." },
        { role: "user", content: facts.join("\n") },
      ]),
    rule: () => ({
      not: [certs.length ? `${certs.map(cert).join(", ")} belgeli üretim` : null, own != null ? `${Math.min(own, want ?? own)} günde teslim` : null, "numune 3-5 iş gününde", "demonte, köşe korumalı koli ile sevkiyat"].filter(Boolean).join(", ").replace(/^./, (c) => c.toUpperCase()) + ".",
    }),
  });
  const existing = await db.query.rfqQuotes.findFirst({ where: and(eq(rfqQuotes.rfqId, rfq.id), eq(rfqQuotes.sellerOrgId, orgId)) });
  return {
    rfq: { id: rfq.id, title: rfq.title, quantity: rfq.quantity, unit: rfq.unit, targetUnitPrice: target },
    fit,
    catalog,
    band,
    suggested,
    leadTimeDays: own != null && want != null ? Math.min(own, want) : (own ?? want ?? null),
    leadNote,
    capacityNote,
    note: result.not,
    source,
    alreadyQuoted: existing ? { unitPrice: existing.unitPrice, leadTimeDays: existing.leadTimeDays } : null,
  };
}
