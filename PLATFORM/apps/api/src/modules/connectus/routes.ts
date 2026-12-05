// ConnectUs AI katmanının uçları: talep ayrıştırma + HS, eşleştirme, güven skoru, belge AI kontrolü, profil asistanı,
// AI Mod (karşılaştırma, denetim, pazarlık) ve üretici asistanı. Hepsi model yokken de kural yedeğiyle çalışır.
import { and, eq, ilike, ne } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth, requireOrgType } from "../../app";
import { organizations, rfqs } from "../../db/schema";
import { forbidden, notFound } from "../../lib/core";
import { compareForRfq, negotiateQuote, vetSupplier } from "../aimode/buyer";
import { opportunities, profileHealth, suggestOffer } from "../aimode/seller";
import { analyzeDocument, listDocuments } from "../docs/check";
import { formatHs, HS_TABLE, suggestHs } from "../hs/hs";
import { rankSellers, rfqText, rfqToRequest } from "../match/engine";
import { loadSellers } from "../match/load";
import { parseRfqText } from "../match/rfq-parse";
import { profileAssistantTurn } from "../profile/assistant";
import { FIELD_LABEL, missingRequired, nextQuestion, PROFILE_FIELDS } from "../profile/fields";

const DOC_LIMIT = 6 * 1024 * 1024;

export async function connectusRoutes(app: FastifyInstance) {
  const { db } = app.ctx;
  const llm = () => app.ctx.llm;
  const uuid = z.uuid();

  // ── Talep: serbest metin → form alanları + HS ──
  app.post("/ai/rfq-parse", { preHandler: requireOrgType("BUYER") }, async (req) => {
    const { text } = z.object({ text: z.string().trim().min(3).max(1500) }).parse(req.body);
    return parseRfqText(db, llm(), req.user.orgId, text);
  });

  app.get("/hs/suggest", { preHandler: requireAuth }, async (req) => {
    const { q } = z.object({ q: z.string().trim().min(2).max(200) }).parse(req.query);
    const r = await suggestHs(db, llm(), req.user.orgId, q);
    return { ...r, picks: r.picks.map((p) => ({ ...p, formatted: formatHs(p.code) })) };
  });
  app.get("/hs/codes", async () => HS_TABLE.map((h) => ({ code: h.code, formatted: formatHs(h.code), title: h.title, chapter: h.chapter })));

  // ── Eşleştirme: alıcının talebi için uygun üreticiler ve elenenler ──
  app.get<{ Params: { id: string } }>("/rfqs/:id/matches", { preHandler: requireOrgType("BUYER") }, async (req) => {
    const rfq = await db.query.rfqs.findFirst({ where: eq(rfqs.id, uuid.parse(req.params.id)) });
    if (!rfq) throw notFound("Teklif talebi");
    if (rfq.buyerOrgId !== req.user.orgId) throw forbidden();
    const request = rfqToRequest(rfq);
    const r = await rankSellers(db, llm(), req.user.orgId, request, rfqText(rfq), { cacheKey: rfq.id });
    return {
      request,
      hs: rfq.hs6 ? { code: rfq.hs6, formatted: formatHs(rfq.hs6), title: rfq.specs?.hsTitle ?? HS_TABLE.find((h) => h.code === rfq.hs6)?.title ?? null } : null,
      matches: r.matches,
      rejected: r.rejected.slice(0, 12),
      rejectedCount: r.rejected.length,
      explainSource: r.explainSource,
      weights: { urun: 0.35, kapasite: 0.25, guven: 0.25, anlamsal: 0.15 },
    };
  });

  // ── Güven skoru G (herkese açık: mağaza sayfası, teklif tablosu) ──
  app.get<{ Params: { id: string } }>("/orgs/:id/trust", async (req) => {
    const [s] = await loadSellers(db, { onlyOrgIds: [uuid.parse(req.params.id)] });
    if (!s) throw notFound("Satıcı");
    return { orgId: s.m.orgId, ...s.trust, capability: { aylik_kapasite: s.m.fields.aylik_kapasite ?? null, moq: s.m.fields.moq ?? null, termin_gun: s.m.fields.termin_gun ?? null, sertifikalar: s.m.fields.sertifikalar ?? [] } };
  });
  app.get("/orgs/trust", async (req) => {
    const { ids } = z.object({ ids: z.string().max(4000) }).parse(req.query);
    const list = ids.split(",").map((x) => x.trim()).filter((x) => uuid.safeParse(x).success).slice(0, 50);
    const sellers = await loadSellers(db, { onlyOrgIds: list });
    return Object.fromEntries(sellers.map((s) => [s.m.orgId, { score: s.trust.score, verifiedDocs: s.trust.verifiedDocs }]));
  });

  // ── Belge AI kontrolü (satıcı) ──
  app.get("/seller/ai-documents", { preHandler: requireOrgType("SELLER") }, async (req) => listDocuments(db, req.user.orgId));
  app.post("/seller/ai-documents", { preHandler: requireOrgType("SELLER"), bodyLimit: DOC_LIMIT + 8192 }, async (req, reply) => {
    const body = z
      .object({ fileName: z.string().trim().min(1).max(160), dataUrl: z.string().regex(/^data:image\/(png|jpeg|webp);base64,/, "Belge görseli (png/jpeg/webp) olmalı").max(DOC_LIMIT) })
      .parse(req.body);
    const [before] = await loadSellers(db, { onlyOrgIds: [req.user.orgId] });
    const r = await analyzeDocument(db, llm(), req.user.orgId, { name: body.fileName, dataUrl: body.dataUrl });
    const [after] = await loadSellers(db, { onlyOrgIds: [req.user.orgId] });
    return reply.status(201).send({ ...r, trustBefore: before?.trust.score ?? null, trustAfter: after?.trust ?? null });
  });

  // ── Profil asistanı (keşif sohbeti) ──
  app.get("/seller/capability", { preHandler: requireOrgType("SELLER") }, async (req) => {
    const org = (await db.query.organizations.findFirst({ where: eq(organizations.id, req.user.orgId) }))!;
    const [s] = await loadSellers(db, { onlyOrgIds: [req.user.orgId] });
    const c = org.capability ?? {};
    return { capability: c, missing: missingRequired(c), next: nextQuestion(c), fields: PROFILE_FIELDS.map((k) => ({ key: k, label: FIELD_LABEL[k] })), trust: s?.trust ?? null };
  });
  app.post("/seller/profile-assistant", { preHandler: requireOrgType("SELLER") }, async (req) => {
    const body = z
      .object({
        messages: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(2000) })).max(30),
        asked: z.array(z.enum(PROFILE_FIELDS)).max(4).optional(),
      })
      .parse(req.body);
    const r = await profileAssistantTurn(db, llm(), req.user.orgId, body);
    const [s] = await loadSellers(db, { onlyOrgIds: [req.user.orgId] });
    return { ...r, trust: s?.trust ?? null };
  });

  // ── AI Mod (alıcı) ──
  app.post("/ai/compare", { preHandler: requireOrgType("BUYER") }, async (req) => {
    const body = z.object({ rfqId: uuid, orgIds: z.array(uuid).max(4).optional() }).parse(req.body);
    return compareForRfq(db, llm(), req.user.orgId, body.rfqId, body.orgIds);
  });
  app.post("/ai/vet", { preHandler: requireOrgType("BUYER") }, async (req) => {
    const body = z.object({ sellerOrgId: uuid }).parse(req.body);
    return vetSupplier(db, llm(), req.user.orgId, body.sellerOrgId);
  });
  app.post("/ai/negotiate", { preHandler: requireOrgType("BUYER") }, async (req) => {
    const body = z.object({ rfqId: uuid, quoteId: uuid }).parse(req.body);
    return negotiateQuote(db, llm(), req.user.orgId, body.rfqId, body.quoteId);
  });
  app.get("/ai/suppliers", { preHandler: requireAuth }, async (req) => {
    const { q } = z.object({ q: z.string().trim().max(80).optional() }).parse(req.query);
    const rows = await db
      .select({ id: organizations.id, name: organizations.legalName, city: organizations.city, district: organizations.district, manufacturerBadge: organizations.manufacturerBadge, verificationStatus: organizations.verificationStatus })
      .from(organizations)
      .where(and(eq(organizations.type, "SELLER"), ne(organizations.verificationStatus, "REJECTED"), q ? ilike(organizations.legalName, `%${q}%`) : undefined))
      .limit(30);
    return rows;
  });

  // ── Üretici AI Asistanı ──
  app.get("/seller/ai/opportunities", { preHandler: requireOrgType("SELLER") }, async (req) => opportunities(db, req.user.orgId));
  app.get("/seller/ai/health", { preHandler: requireOrgType("SELLER") }, async (req) => profileHealth(db, req.user.orgId));
  app.post("/seller/ai/offer-suggest", { preHandler: requireOrgType("SELLER") }, async (req) => {
    const { rfqId } = z.object({ rfqId: uuid }).parse(req.body);
    return suggestOffer(db, llm(), req.user.orgId, rfqId);
  });
}
