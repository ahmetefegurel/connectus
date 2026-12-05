// POST /api/hs/suggest  { text } → HS adayları + model seçimi (üretici ürün tarifi için)
import { suggestHs } from "@/lib/ai/hs";

export const maxDuration = 30;

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { text?: unknown };
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (text.length < 3) return Response.json({ error: "Ürün tarifi çok kısa" }, { status: 400 });
  try {
    return Response.json(await suggestHs(text));
  } catch (e) {
    console.error("[api/hs/suggest]", e);
    return Response.json({ error: "HS önerisi alınamadı" }, { status: 500 });
  }
}
