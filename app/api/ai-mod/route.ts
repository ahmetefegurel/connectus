// POST /api/ai-mod { text, tab, rfqId? } → AI Mod ajanı, NDJSON olay akışı
import { aiModeTurn, type AiModeTab } from "@/lib/aimode/agent";

export const maxDuration = 60;
const TABS: AiModeTab[] = ["auto", "kaynak", "denetim", "pazarlik"];

export async function POST(request: Request) {
  const b = (await request.json().catch(() => ({}))) as { text?: unknown; tab?: unknown; rfqId?: unknown };
  const text = typeof b.text === "string" ? b.text.trim().slice(0, 1000) : "";
  const tab = TABS.includes(b.tab as AiModeTab) ? (b.tab as AiModeTab) : "auto";
  const rfqId = typeof b.rfqId === "string" && /^[0-9a-f-]{36}$/.test(b.rfqId) ? b.rfqId : null;
  if (text.length < 3) return Response.json({ error: "Ne istediğini biraz daha anlat" }, { status: 400 });
  return new Response(aiModeTurn(text, tab, { rfqId }), {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" },
  });
}
