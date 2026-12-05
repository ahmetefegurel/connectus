// POST /api/uretici/belgeler (multipart: file) → yükle + görsel analiz + tutarlılık + güven skoru
// GET  /api/uretici/belgeler → belgeler
import { analyzeDocument, listDocuments } from "@/lib/producer/documents";
import { demoOrgId, loadProfile } from "@/lib/producer/profile";

export const maxDuration = 60;

const MAX_BYTES = 8 * 1024 * 1024;
const TYPES = ["image/png", "image/jpeg", "image/webp"];

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return Response.json({ error: "Dosya gelmedi" }, { status: 400 });
  if (!TYPES.includes(file.type)) return Response.json({ error: "PNG, JPEG ya da WEBP görsel yükleyin" }, { status: 400 });
  if (file.size > MAX_BYTES) return Response.json({ error: "Dosya 8 MB'tan büyük olamaz" }, { status: 400 });
  try {
    const orgId = await demoOrgId();
    const result = await analyzeDocument(orgId, { name: file.name, type: file.type, data: Buffer.from(await file.arrayBuffer()) });
    return Response.json({ ...result, profile: await loadProfile(orgId) });
  } catch (e) {
    console.error("[api/uretici/belgeler]", e);
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}

export async function GET() {
  try {
    return Response.json(await listDocuments(await demoOrgId()));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
