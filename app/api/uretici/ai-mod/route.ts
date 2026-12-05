// POST /api/uretici/ai-mod { text, tab, rfqId? } → üretici AI Mod ajanı, NDJSON olay akışı
import { producerAiModeTurn, type ProducerTab } from "@/lib/aimode/producer-agent";
import { demoOrgId } from "@/lib/producer/profile";

export const maxDuration = 60;
const TABS: ProducerTab[] = ["auto", "firsat", "profil", "teklif"];

export async function POST(request: Request) {
  const b = (await request.json().catch(() => ({}))) as { text?: unknown; tab?: unknown; rfqId?: unknown };
  const text = typeof b.text === "string" ? b.text.trim().slice(0, 1000) : "";
  const tab = TABS.includes(b.tab as ProducerTab) ? (b.tab as ProducerTab) : "auto";
  const rfqId = typeof b.rfqId === "string" && /^[0-9a-f-]{36}$/.test(b.rfqId) ? b.rfqId : null;
  if (text.length < 3) return Response.json({ error: "Ne istediğinizi biraz daha anlatın" }, { status: 400 });
  try {
    const orgId = await demoOrgId();
    return new Response(producerAiModeTurn(orgId, text, tab, { rfqId }), {
      headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" },
    });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
