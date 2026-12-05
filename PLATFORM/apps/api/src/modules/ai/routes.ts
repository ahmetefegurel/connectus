import { and, desc, eq, gte, type SQL } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth, requireOrgType } from "../../app";
import { aiRuns, conversations } from "../../db/schema";
import { AppError, forbidden, notFound } from "../../lib/core";
import { draftListingFromImage, runSourcingAgent, suggestReply } from "./features";
import { AiError } from "./llm";
import { FallbackLlm } from "./router";

const IMAGE_LIMIT = 8 * 1024 * 1024;
const dataUrl = z
  .string()
  .regex(/^data:image\/(jpeg|png|webp);base64,/, "Görsel data URL (jpeg/png/webp) olmalı")
  .max(IMAGE_LIMIT, "Görsel çok büyük, 1600px altına küçültün");

export async function aiRoutes(app: FastifyInstance) {
  const { db } = app.ctx;
  const llmOrFail = () => {
    if (!app.ctx.llm) throw new AppError(503, "AI_DISABLED", "AI modeli yapılandırılmamış (AI_BASE_URL / AI_API_KEY / AI_MODEL)");
    return app.ctx.llm;
  };
  const wrap = async <T>(fn: () => Promise<T>) => {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof AiError) throw new AppError(502, "AI_ERROR", e.message);
      throw e;
    }
  };

  app.get("/ai/status", async () => {
    const llm = app.ctx.llm;
    if (!llm) return { enabled: false };
    const chain = llm instanceof FallbackLlm ? llm : null;
    return {
      enabled: true,
      mock: "isMock" in llm,
      provider: llm.providerName,
      model: llm.model,
      visionModel: llm.visionModel,
      embeddingModel: llm.embeddingModel,
      fallback: chain ? { provider: chain.fallback.providerName, model: chain.fallback.model } : null,
      primaryBlocked: chain?.primaryBlocked() ?? null,
    };
  });

  // ── Şeffaflık paneli: son AI çağrıları (amaç, model, süre, token, maliyet, kaynak) ──
  app.get("/ai/runs", { preHandler: requireAuth }, async (req) => {
    const own: SQL | undefined = req.user.orgType === "PLATFORM" ? undefined : eq(aiRuns.orgId, req.user.orgId);
    const since = new Date(Date.now() - 6 * 3600_000);
    const rows = await db
      .select()
      .from(aiRuns)
      .where(and(own, gte(aiRuns.createdAt, since)))
      .orderBy(desc(aiRuns.createdAt))
      .limit(200);
    const runs = rows.slice(0, 60);
    const done = rows.filter((r) => r.ok);
    return {
      runs,
      totals: {
        count: rows.length,
        ok: done.length,
        costUsd: rows.reduce((s, r) => s + (r.costUsd ?? 0), 0),
        avgMs: done.length ? Math.round(done.reduce((s, r) => s + r.durationMs, 0) / done.length) : null,
        museCalls: done.filter((r) => r.source === "model" && !r.fallback && /muse/i.test(`${r.provider} ${r.model}`)).length,
        fallbackCalls: rows.filter((r) => r.fallback).length,
        ruleCalls: rows.filter((r) => r.source === "kural").length,
      },
    };
  });

  app.post(
    "/ai/listing-draft",
    { preHandler: requireOrgType("SELLER"), bodyLimit: IMAGE_LIMIT + 4096 },
    async (req) => {
      const body = z.object({ image: dataUrl, hint: z.string().max(300).optional() }).parse(req.body);
      const llm = llmOrFail();
      return wrap(() => draftListingFromImage(db, llm, req.user.orgId, body.image, body.hint));
    },
  );

  app.post("/ai/agent", { preHandler: requireOrgType("BUYER"), bodyLimit: IMAGE_LIMIT + 65536 }, async (req) => {
    const body = z
      .object({
        messages: z
          .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(4000) }))
          .min(1)
          .max(20),
        image: dataUrl.optional(),
      })
      .parse(req.body);
    const llm = llmOrFail();
    return wrap(() => runSourcingAgent(db, llm, req.user.orgId, { messages: body.messages, imageDataUrl: body.image }));
  });

  app.post<{ Params: { id: string } }>("/ai/conversations/:id/suggest-reply", { preHandler: requireAuth }, async (req) => {
    const id = z.uuid().parse(req.params.id);
    const conv = await db.query.conversations.findFirst({ where: eq(conversations.id, id) });
    if (!conv) throw notFound("Sohbet");
    if (conv.buyerOrgId !== req.user.orgId && conv.sellerOrgId !== req.user.orgId) throw forbidden();
    const llm = llmOrFail();
    return wrap(() => suggestReply(db, llm, req.user.orgId, id));
  });
}
