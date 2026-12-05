// POST /api/rfq  { text } → ayrıştırma + HS + eşleşmeler + elenenler
import { runRfqPipeline } from "@/lib/rfq/pipeline";

export const maxDuration = 60;

export async function POST(request: Request) {
  let text = "";
  try {
    const body = (await request.json()) as { text?: unknown };
    text = typeof body.text === "string" ? body.text.trim() : "";
  } catch {
    return Response.json({ error: "Geçersiz istek gövdesi" }, { status: 400 });
  }
  if (text.length < 5) return Response.json({ error: "Talep çok kısa" }, { status: 400 });
  if (text.length > 1000) return Response.json({ error: "Talep en fazla 1000 karakter olabilir" }, { status: 400 });

  try {
    return Response.json(await runRfqPipeline(text));
  } catch (e) {
    console.error("[api/rfq]", e);
    return Response.json({ error: "Talep işlenemedi. Veritabanı bağlantısını kontrol edin." }, { status: 500 });
  }
}
