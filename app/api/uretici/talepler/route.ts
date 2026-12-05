// GET /api/uretici/talepler → demo üreticisinin (Ayşe) eşleştiği talepler, alıcı adı gizli
import { producerRfqs } from "@/lib/offers";
import { demoOrgId } from "@/lib/producer/profile";

export async function GET() {
  try {
    return Response.json(await producerRfqs(await demoOrgId()));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
