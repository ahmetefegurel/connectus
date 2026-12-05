// Keşif ajanı: Claude + 5 tool, akışlı (NDJSON olay akışı).
// Model hiç cevap veremezse aynı tur kural tabanlı durum makinesiyle (nextQuestion + parseAnswer) tamamlanır.
import { stepCountIs, streamText, tool } from "ai";
import { z } from "zod";
import { db } from "@/lib/db";
import { parseAnswer } from "@/lib/discovery/answer-parser";
import { FIELD_LABEL, formatFieldValue, missingRequired, nextQuestion, PROFILE_FIELDS, type ProfileField } from "@/lib/discovery/fields";
import { addProduct, loadProfile, normalizeFieldValue, setField, type ProducerProfile } from "@/lib/producer/profile";
import { publishProfile } from "@/lib/producer/publish";
import { chatModel, modelBlocked, modelIdFor, noteModelError } from "./client";
import { costUsd, priceFor } from "./cost";
import { suggestHs } from "./hs";
import { logLlmCall } from "./log";
import { DISCOVERY_PROMPT } from "./prompts";

export type DiscoveryEvent =
  | { t: "text"; v: string }
  | { t: "tool"; name: string; input: unknown; result: string }
  | { t: "flag"; field: string; note: string }
  | { t: "profile"; profile: ProducerProfile }
  | { t: "done"; mode: "model" | "kural"; model?: string; latencyMs: number; finished: boolean; error?: string }
  | { t: "error"; message: string };

type Msg = { role: "user" | "assistant"; content: string };
type SessionState = { lastAsked?: ProfileField[]; flags?: { field: string; note: string }[] };

const MAX_HISTORY = 12;

async function getSession(orgId: string) {
  const sql = db();
  const rows = await sql<{ id: string; messages: Msg[]; state: SessionState }[]>`
    select id, messages, state from discovery_sessions where org_id = ${orgId} and status = 'acik'
    order by created_at desc limit 1`;
  if (rows[0]) return rows[0];
  const [row] = await sql<{ id: string; messages: Msg[]; state: SessionState }[]>`
    insert into discovery_sessions (org_id) values (${orgId}) returning id, messages, state`;
  return row;
}

async function saveSession(id: string, messages: Msg[], state: SessionState) {
  const sql = db();
  await sql`update discovery_sessions set messages = ${sql.json(messages)}, state = ${sql.json(JSON.parse(JSON.stringify(state)))}, updated_at = now() where id = ${id}`;
}

function profileView(p: ProducerProfile) {
  const q = nextQuestion(p.fields);
  return {
    firma: `${p.name} (${p.city})`,
    alanlar: Object.fromEntries(PROFILE_FIELDS.map((k) => [k, p.fields[k] ?? null])),
    eksik_zorunlu: p.missing,
    siradaki_soru: q ? { alanlar: q.fields, ornek_soru: q.text } : null,
    urunler: p.products.map((x) => `${x.description}${x.hs6 ? ` (HS ${x.hs6})` : ""}`),
  };
}

export function discoveryTurn(orgId: string, userText: string): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    async start(controller) {
      const emit = (e: DiscoveryEvent) => controller.enqueue(enc.encode(JSON.stringify(e) + "\n"));
      try {
        const session = await getSession(orgId);
        const messages: Msg[] = [...(session.messages ?? [])];
        const state: SessionState = { ...(session.state ?? {}) };

        // Açılış: model çağırmadan, sabit ve hızlı
        if (!userText.trim()) {
          const p = await loadProfile(orgId);
          const q = nextQuestion(p.fields);
          const hello = messages.length
            ? q?.text ?? "Profiliniz tamam görünüyor."
            : `Merhaba! ${p.name.split(" ").slice(0, 2).join(" ")} için profilinizi birlikte dolduralım; birkaç kısa soru soracağım. ${q?.text ?? ""}`;
          if (!messages.length) messages.push({ role: "assistant", content: hello });
          state.lastAsked = q?.fields;
          await saveSession(session.id, messages, state);
          emit({ t: "text", v: hello });
          emit({ t: "profile", profile: p });
          emit({ t: "done", mode: "kural", latencyMs: 0, finished: false });
          controller.close();
          return;
        }

        messages.push({ role: "user", content: userText });
        const t0 = performance.now();
        let text = "";
        let finished = false;
        const toolCalls: { name: string; input: unknown; result: string }[] = [];
        const record = (name: string, input: unknown, result: string) => {
          toolCalls.push({ name, input, result });
          emit({ t: "tool", name, input, result });
        };
        const modelId = modelIdFor("discovery");

        try {
          const blocked = modelBlocked();
          if (blocked) throw new Error(blocked);
          const result = streamText({
            model: chatModel(modelId),
            instructions: DISCOVERY_PROMPT.text,
            temperature: 0.5,
            stopWhen: stepCountIs(6),
            abortSignal: AbortSignal.timeout(30_000),
            onError: () => {}, // hata aşağıda stream'den yakalanıyor; terminale yığın basma
            messages: messages.slice(-MAX_HISTORY).map((m) =>
              m.role === "user" ? { role: "user" as const, content: `<uretici>${m.content}</uretici>` } : { role: "assistant" as const, content: m.content },
            ),
            tools: {
              get_profile: tool({
                description: "Mevcut profil alanlarını, eksik zorunlu alanları ve sıradaki sorunun konusunu döndürür.",
                inputSchema: z.object({}),
                execute: async () => {
                  const v = profileView(await loadProfile(orgId));
                  record("get_profile", {}, `eksik: ${v.eksik_zorunlu.join(", ") || "yok"}`);
                  return v;
                },
              }),
              update_profile: tool({
                description: "Profilde tek bir alanı günceller. Sayısal alanlara sayı, liste alanlarına dizi ver.",
                inputSchema: z.object({
                  field: z.enum(PROFILE_FIELDS),
                  value: z.union([z.number(), z.string(), z.array(z.string())]),
                  source: z.string().describe("Üreticinin bu bilgiyi verdiği ifade, kısaca"),
                }),
                execute: async ({ field, value, source }) => {
                  const v = normalizeFieldValue(field, value);
                  if (v == null) {
                    record("update_profile", { field, value }, "geçersiz değer");
                    return { ok: false, error: "Değer anlaşılamadı, üreticiden teyit iste." };
                  }
                  await setField(orgId, field, v);
                  const p = await loadProfile(orgId);
                  record("update_profile", { field, value: v, source }, `${FIELD_LABEL[field]} = ${formatFieldValue(field, v)}`);
                  emit({ t: "profile", profile: p });
                  return { ok: true, eksik_zorunlu: p.missing };
                },
              }),
              add_product: tool({
                description: "Üreticinin bahsettiği yeni bir ürün grubunu ekler; HS kodu tablodan aranır.",
                inputSchema: z.object({ description: z.string() }),
                execute: async ({ description }) => {
                  const hs = await suggestHs(description, orgId);
                  const top = hs.picks[0];
                  await addProduct(orgId, { description, hs6: top?.code ?? null, confidence: top?.confidence });
                  record("add_product", { description }, top ? `HS ${top.code}` : "HS bulunamadı");
                  emit({ t: "profile", profile: await loadProfile(orgId) });
                  return { ok: true, hs6: top?.code ?? null, hs_aciklama: top?.description ?? null };
                },
              }),
              flag_inconsistency: tool({
                description: "Üreticinin söyledikleri arasında çelişki ya da gerçekçi olmayan bir değer varsa işaretler.",
                inputSchema: z.object({ field: z.string(), note: z.string() }),
                execute: async ({ field, note }) => {
                  state.flags = [...(state.flags ?? []), { field, note }];
                  record("flag_inconsistency", { field, note }, "işaretlendi");
                  emit({ t: "flag", field, note });
                  return { ok: true };
                },
              }),
              finish_discovery: tool({
                description: "Zorunlu alanlar dolduğunda görüşmeyi bitirir; özet yazılır ve profil yayına alınır.",
                inputSchema: z.object({}),
                execute: async () => {
                  const p = await loadProfile(orgId);
                  const miss = missingRequired(p.fields);
                  if (miss.length) {
                    record("finish_discovery", {}, `bitirilemedi, eksik: ${miss.join(", ")}`);
                    return { ok: false, eksik_zorunlu: miss };
                  }
                  const transcript = messages.map((m) => `${m.role === "user" ? "Üretici" : "ConnectUs"}: ${m.content}`).join("\n");
                  const { summary } = await publishProfile(orgId, transcript);
                  finished = true;
                  record("finish_discovery", {}, "profil yayında");
                  emit({ t: "profile", profile: await loadProfile(orgId) });
                  return { ok: true, anlati: summary.anlati };
                },
              }),
            },
          });

          for await (const part of result.stream) {
            if (part.type === "text-delta") {
              text += part.text;
              emit({ t: "text", v: part.text });
            } else if (part.type === "error") {
              throw part.error instanceof Error ? part.error : new Error(String(part.error));
            }
          }
          const usage = await result.totalUsage;
          const latencyMs = Math.round(performance.now() - t0);
          await logLlmCall({
            task: "discovery",
            model: modelId,
            promptVersion: DISCOVERY_PROMPT.version,
            ok: true,
            inputTokens: usage.inputTokens,
            outputTokens: usage.outputTokens,
            latencyMs,
            costUsd: costUsd(usage, priceFor(modelId)),
            input: { text: userText },
            output: { text },
            toolCalls,
            refId: orgId,
          });
          messages.push({ role: "assistant", content: text || "Teşekkürler, not aldım." });
          await saveSession(session.id, messages, state);
          emit({ t: "profile", profile: await loadProfile(orgId) });
          emit({ t: "done", mode: "model", model: modelId, latencyMs, finished });
        } catch (err) {
          noteModelError(err);
          const error = String((err as Error).message ?? err).slice(0, 300);
          await logLlmCall({
            task: "discovery", model: modelId, promptVersion: DISCOVERY_PROMPT.version, ok: false, error,
            latencyMs: Math.round(performance.now() - t0), input: { text: userText }, toolCalls, refId: orgId,
          });
          if (text) {
            // Model yarıda kaldı: yazdığı kadarını sakla, kullanıcı tekrar yazabilir
            messages.push({ role: "assistant", content: text });
            await saveSession(session.id, messages, state);
            emit({ t: "done", mode: "model", model: modelId, latencyMs: Math.round(performance.now() - t0), finished, error });
          } else {
            await ruleTurn(orgId, userText, messages, state, session.id, emit, error, t0);
          }
        }
      } catch (e) {
        emit({ t: "error", message: (e as Error).message });
      }
      controller.close();
    },
  });
}

/** Model yokken aynı tur: cevaptan alanları çıkar, profile yaz, sıradaki soruyu sor ya da bitir. */
async function ruleTurn(
  orgId: string,
  userText: string,
  messages: Msg[],
  state: SessionState,
  sessionId: string,
  emit: (e: DiscoveryEvent) => void,
  error: string,
  t0: number,
) {
  const parsed = parseAnswer(userText, state.lastAsked ?? []);
  for (const [k, v] of Object.entries(parsed)) {
    const field = k as ProfileField;
    const value = normalizeFieldValue(field, v);
    if (value == null) continue;
    await setField(orgId, field, value);
    emit({ t: "tool", name: "update_profile", input: { field, value }, result: `${FIELD_LABEL[field]} = ${formatFieldValue(field, value)}` });
  }
  let p = await loadProfile(orgId);
  emit({ t: "profile", profile: p });

  const got = Object.keys(parsed).length;
  const q = nextQuestion(p.fields);
  let reply: string;
  let finished = false;
  if (missingRequired(p.fields).length === 0) {
    const transcript = messages.map((m) => `${m.role === "user" ? "Üretici" : "ConnectUs"}: ${m.content}`).join("\n");
    await publishProfile(orgId, transcript);
    p = await loadProfile(orgId);
    emit({ t: "tool", name: "finish_discovery", input: {}, result: "profil yayında" });
    emit({ t: "profile", profile: p });
    reply = "Teşekkürler, zorunlu bilgiler tamam. Profiliniz yayında; şimdi belgenizi yükleyerek güven skorunuzu artırabilirsiniz.";
    finished = true;
  } else {
    reply = got ? `Not aldım. ${q?.text ?? ""}` : `Tam anlayamadım, rakamla yazabilir misiniz? ${q?.text ?? ""}`;
    state.lastAsked = q?.fields;
  }
  messages.push({ role: "assistant", content: reply });
  await saveSession(sessionId, messages, state);
  await logLlmCall({
    task: "discovery", model: "kural-yedegi", promptVersion: "kural@1", ok: true, latencyMs: Math.round(performance.now() - t0),
    input: { text: userText }, output: { text: reply }, refId: orgId,
    toolCalls: Object.entries(parsed).map(([field, value]) => ({ name: "update_profile", input: { field, value } })),
  });
  emit({ t: "text", v: reply });
  emit({ t: "done", mode: "kural", latencyMs: Math.round(performance.now() - t0), finished, error });
}
