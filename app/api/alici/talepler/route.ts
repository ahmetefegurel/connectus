// GET /api/alici/talepler → demo alıcısının (Kerem) talepleri ve gelen teklifler
import { buyerRfqs, demoBuyerOrgId } from "@/lib/offers";

export async function GET() {
  try {
    return Response.json(await buyerRfqs(await demoBuyerOrgId()));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
