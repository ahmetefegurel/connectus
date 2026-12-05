// POST /api/teklifler { rfqId, unitPrice, leadTimeDays, note } → demo üreticisinin teklifi
import { submitOffer } from "@/lib/offers";
import { demoOrgId } from "@/lib/producer/profile";

export async function POST(request: Request) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const rfqId = typeof b.rfqId === "string" ? b.rfqId : "";
  const unitPrice = Number(b.unitPrice);
  const leadTimeDays = Math.round(Number(b.leadTimeDays));
  const note = typeof b.note === "string" && b.note.trim() ? b.note.trim().slice(0, 500) : null;
  if (!/^[0-9a-f-]{36}$/.test(rfqId)) return Response.json({ error: "Geçersiz talep" }, { status: 400 });
  if (!(unitPrice > 0 && unitPrice < 100000)) return Response.json({ error: "Birim fiyat 0'dan büyük olmalı" }, { status: 400 });
  if (!(leadTimeDays > 0 && leadTimeDays <= 365)) return Response.json({ error: "Termin 1-365 gün arası olmalı" }, { status: 400 });
  try {
    await submitOffer(await demoOrgId(), { rfqId, unitPrice, leadTimeDays, note });
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
