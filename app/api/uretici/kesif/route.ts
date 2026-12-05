// POST /api/uretici/kesif { text } → keşif ajanı turu, NDJSON olay akışı
// Boş text: açılış mesajı (model çağrılmaz).
import { discoveryTurn } from "@/lib/ai/discovery-agent";
import { demoOrgId } from "@/lib/producer/profile";

export const maxDuration = 60;

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { text?: unknown };
  const text = typeof body.text === "string" ? body.text.slice(0, 1500) : "";
  try {
    const orgId = await demoOrgId();
    return new Response(discoveryTurn(orgId, text), {
      headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" },
    });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
