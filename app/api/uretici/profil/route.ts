// GET /api/uretici/profil → demo üreticisinin (Ayşe) profili
import { demoOrgId, loadProfile } from "@/lib/producer/profile";

export async function GET() {
  try {
    return Response.json(await loadProfile(await demoOrgId()));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
