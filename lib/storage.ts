// Belge görselleri: Supabase Storage, özel "documents" bucket'ı. Yalnızca sunucuda (service role anahtarı).
// Storage ayarlı değilse dosya saklanmaz ama analiz yine yapılır (demo bozulmaz).
import { createClient } from "@supabase/supabase-js";

const BUCKET = "documents";

function client() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

export async function uploadDocument(orgId: string, fileName: string, data: Buffer, contentType: string): Promise<{ path: string; stored: boolean; error?: string }> {
  const safe = fileName.normalize("NFKD").replace(/[^\w.-]+/g, "_").slice(-80);
  const path = `${orgId}/${Date.now()}-${safe}`;
  const sb = client();
  if (!sb) return { path: `yerel/${safe}`, stored: false, error: "Supabase Storage ayarlı değil" };
  const { error } = await sb.storage.from(BUCKET).upload(path, data, { contentType, upsert: false });
  if (error) return { path: `yerel/${safe}`, stored: false, error: error.message };
  return { path, stored: true };
}

export async function signedUrl(path: string, seconds = 600): Promise<string | null> {
  const sb = client();
  if (!sb || path.startsWith("yerel/")) return null;
  const { data } = await sb.storage.from(BUCKET).createSignedUrl(path, seconds);
  return data?.signedUrl ?? null;
}
