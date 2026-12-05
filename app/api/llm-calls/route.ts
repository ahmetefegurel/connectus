// GET /api/llm-calls?since=<id> → şeffaflık paneli: son model çağrıları (en yeni başta) ve toplamlar
import { db } from "@/lib/db";

const clip = (v: unknown, n = 3000) => {
  if (v == null) return null;
  const s = JSON.stringify(v, null, 1);
  return s.length > n ? `${s.slice(0, n)}\n… (${s.length - n} karakter daha)` : s;
};

export async function GET(request: Request) {
  const since = Number(new URL(request.url).searchParams.get("since") ?? 0) || 0;
  try {
    const sql = db();
    const rows = await sql<
      { id: string; created_at: string; task: string; model: string; fallback_used: boolean; prompt_version: string | null; ok: boolean; error: string | null; input_tokens: number | null; output_tokens: number | null; latency_ms: number | null; cost_usd: string | null; input: unknown; output: unknown; tool_calls: unknown }[]
    >`select * from llm_calls where id > ${since} and created_at > now() - interval '6 hours' order by id desc limit 60`;
    const [t] = await sql<{ n: number; cost: string | null; avg_ms: number | null; muse: number; ok: number }[]>`
      select count(*)::int as n, sum(cost_usd) as cost, avg(latency_ms) filter (where ok)::int as avg_ms,
             count(*) filter (where model like 'meta/muse%' and ok)::int as muse, count(*) filter (where ok)::int as ok
      from llm_calls where created_at > now() - interval '6 hours'`;
    return Response.json({
      calls: rows.map((r) => ({
        id: Number(r.id),
        at: r.created_at,
        task: r.task,
        model: r.model,
        fallbackUsed: r.fallback_used,
        promptVersion: r.prompt_version,
        ok: r.ok,
        error: r.error,
        inputTokens: r.input_tokens,
        outputTokens: r.output_tokens,
        latencyMs: r.latency_ms,
        costUsd: r.cost_usd == null ? null : Number(r.cost_usd),
        input: clip(r.input, 1500),
        output: clip(r.output),
        toolCalls: clip(r.tool_calls, 2000),
      })),
      totals: { count: t.n, ok: t.ok, costUsd: Number(t.cost ?? 0), avgLatencyMs: t.avg_ms, museCalls: t.muse },
    });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
