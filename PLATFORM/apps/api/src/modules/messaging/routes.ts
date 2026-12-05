import { LEAKAGE_WARNING, maskContactInfo } from "@tedarikhub/shared";
import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth, requireOrgType } from "../../app";
import { conversations, messages, organizations } from "../../db/schema";
import { badRequest, forbidden, notFound } from "../../lib/core";
import { classifyLeakage } from "../ai/features";

/**
 * Platform içi mesajlaşma. MVP: REST + kısa aralıklı yenileme (polling).
 * Faz 2: WebSocket / push bildirim.
 */
export async function messagingRoutes(app: FastifyInstance) {
  const { db, clock } = app.ctx;

  app.post("/conversations", { preHandler: requireOrgType("BUYER") }, async (req, reply) => {
    const body = z.object({ sellerOrgId: z.uuid(), productId: z.uuid().optional() }).parse(req.body);
    const seller = await db.query.organizations.findFirst({ where: eq(organizations.id, body.sellerOrgId) });
    if (!seller || seller.type !== "SELLER") throw badRequest("INVALID_SELLER", "Satıcı bulunamadı");
    const [created] = await db
      .insert(conversations)
      .values({ buyerOrgId: req.user.orgId, sellerOrgId: body.sellerOrgId, productId: body.productId })
      .onConflictDoNothing()
      .returning();
    const conv =
      created ??
      (await db.query.conversations.findFirst({
        where: and(eq(conversations.buyerOrgId, req.user.orgId), eq(conversations.sellerOrgId, body.sellerOrgId)),
      }));
    return reply.status(created ? 201 : 200).send(conv);
  });

  app.get("/conversations", { preHandler: requireAuth }, async (req) => {
    const rows = await db
      .select()
      .from(conversations)
      .where(or(eq(conversations.buyerOrgId, req.user.orgId), eq(conversations.sellerOrgId, req.user.orgId)))
      .orderBy(desc(conversations.lastMessageAt));
    const ids = [...new Set(rows.flatMap((c) => [c.buyerOrgId, c.sellerOrgId]))];
    const orgs = ids.length
      ? await db
          .select({ id: organizations.id, legalName: organizations.legalName })
          .from(organizations)
          .where(inArray(organizations.id, ids))
      : [];
    return rows.map((c) => {
      const otherId = c.buyerOrgId === req.user.orgId ? c.sellerOrgId : c.buyerOrgId;
      return { ...c, counterpart: orgs.find((o) => o.id === otherId) };
    });
  });

  async function loadConv(id: string, orgId: string) {
    const conv = await db.query.conversations.findFirst({ where: eq(conversations.id, id) });
    if (!conv) throw notFound("Sohbet");
    if (conv.buyerOrgId !== orgId && conv.sellerOrgId !== orgId) throw forbidden();
    return conv;
  }

  app.get<{ Params: { id: string } }>("/conversations/:id/messages", { preHandler: requireAuth }, async (req) => {
    const conv = await loadConv(z.uuid().parse(req.params.id), req.user.orgId);
    const rows = await db
      .select({
        id: messages.id,
        senderOrgId: messages.senderOrgId,
        body: messages.body,
        masked: messages.leakageFindings,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .where(eq(messages.conversationId, conv.id))
      .orderBy(asc(messages.createdAt));
    return rows.map((m) => ({ ...m, masked: m.masked.length > 0, mine: m.senderOrgId === req.user.orgId }));
  });

  app.post<{ Params: { id: string } }>("/conversations/:id/messages", { preHandler: requireAuth }, async (req, reply) => {
    const conv = await loadConv(z.uuid().parse(req.params.id), req.user.orgId);
    const { body } = z.object({ body: z.string().min(1).max(4000) }).parse(req.body);
    // Karar 16: maskele + uyar, engelleme
    const { masked, findings } = maskContactInfo(body) as { masked: string; findings: string[] };
    // Regex somut bilgi bulamadıysa model örtük girişimi kontrol eder ("akşam dükkana gel, elden hallederiz")
    let aiReason: string | undefined;
    if (findings.length === 0 && app.ctx.llm) {
      const verdict = await classifyLeakage(db, app.ctx.llm, req.user.orgId, body);
      if (verdict?.offPlatformIntent && verdict.confidence >= 0.7) {
        findings.push("AI_OFF_PLATFORM_INTENT");
        aiReason = verdict.reason;
      }
    }
    const [msg] = await db
      .insert(messages)
      .values({
        conversationId: conv.id,
        senderUserId: req.user.userId,
        senderOrgId: req.user.orgId,
        body: masked,
        rawBody: body,
        leakageFindings: findings,
      })
      .returning();
    await db.update(conversations).set({ lastMessageAt: clock.now() }).where(eq(conversations.id, conv.id));
    return reply.status(201).send({
      id: msg!.id,
      body: msg!.body,
      createdAt: msg!.createdAt,
      warning: findings.length
        ? aiReason
          ? `Bu mesaj ödemeyi veya iletişimi platform dışına taşıyor olabilir (${aiReason}). Platform dışı ödemeler teslim onayı ve iade sürecinin dışında kalır.`
          : LEAKAGE_WARNING
        : undefined,
    });
  });
}
