// POST /api/uretici/urunler { text }  → ürünlere böl + HS önerileri
// PUT  /api/uretici/urunler { items } → onaylanan ürünleri kaydet
import { demoOrgId, loadProfile, recomputeTrust, replaceProducts } from "@/lib/producer/profile";
import { suggestProducts } from "@/lib/producer/products";

export const maxDuration = 60;

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { text?: unknown };
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (text.length < 3) return Response.json({ error: "Ürün tarifi çok kısa" }, { status: 400 });
  try {
    return Response.json(await suggestProducts(text, await demoOrgId()));
  } catch (e) {
    console.error("[api/uretici/urunler]", e);
    return Response.json({ error: "Ürün önerisi alınamadı" }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { items?: { description?: unknown; hs6?: unknown; confidence?: unknown }[] };
  const items = (body.items ?? [])
    .map((i) => ({
      description: String(i.description ?? "").trim(),
      hs6: typeof i.hs6 === "string" && /^\d{6}$/.test(i.hs6) ? i.hs6 : null,
      confidence: typeof i.confidence === "number" ? i.confidence : undefined,
    }))
    .filter((i) => i.description);
  if (!items.length) return Response.json({ error: "En az bir ürün gerekli" }, { status: 400 });
  const orgId = await demoOrgId();
  await replaceProducts(orgId, items);
  await recomputeTrust(orgId);
  return Response.json(await loadProfile(orgId));
}
