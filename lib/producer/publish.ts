// Keşif bitişi: DiscoverySummary (model, yedeği kalıp metin) → anlatı embedding'i → profil yayında.
import { embedOne } from "@/lib/ai/embed";
import { SUMMARY_PROMPT } from "@/lib/ai/prompts";
import type { StepMeta } from "@/lib/ai/rfq";
import { runStructured } from "@/lib/ai/run";
import { DiscoverySummary } from "@/lib/ai/schemas";
import { db, toVector } from "@/lib/db";
import { FIELD_LABEL, formatFieldValue, PROFILE_FIELDS } from "@/lib/discovery/fields";
import { loadProfile, recomputeTrust } from "./profile";

export async function publishProfile(orgId: string, transcript: string): Promise<{ summary: DiscoverySummary; meta: StepMeta }> {
  const p = await loadProfile(orgId);
  const facts = PROFILE_FIELDS.filter((k) => p.fields[k] != null)
    .map((k) => `${FIELD_LABEL[k]}: ${formatFieldValue(k, p.fields[k])}`)
    .join("\n");
  const products = p.products.map((x) => x.description).join(", ");

  let summary: DiscoverySummary;
  let meta: StepMeta;
  try {
    const r = await runStructured({
      task: "summary",
      schema: DiscoverySummary,
      instructions: SUMMARY_PROMPT.text,
      promptVersion: SUMMARY_PROMPT.version,
      temperature: 0.3,
      prompt: `<firma>${p.name}, ${p.city}${p.district ? ` / ${p.district}` : ""}</firma>\n<urunler>${products}</urunler>\n<alanlar>\n${facts}\n</alanlar>\n<gorusme>\n${transcript.slice(-4000)}\n</gorusme>`,
      logInput: { orgId, products, facts },
      refId: orgId,
    });
    summary = r.output;
    meta = { ...r.meta, source: "model" };
  } catch (e) {
    summary = {
      anlati: [
        `${p.city}${p.district ? ` / ${p.district}` : ""} merkezli${p.fields.calisan_sayisi ? `, ${p.fields.calisan_sayisi} çalışanlı` : ""} üretici.`,
        products ? `Ürünler: ${products}.` : "",
        p.fields.aylik_kapasite ? `Aylık kapasite ${formatFieldValue("aylik_kapasite", p.fields.aylik_kapasite)}.` : "",
      ].filter(Boolean).join(" "),
      gucluYonler: [],
      reddettigiIsler: p.fields.reddedilen_isler ?? null,
      darbogaz: null,
    };
    meta = { source: "kural", error: (e as Error).message };
  }

  let embedding: number[] | null = null;
  try {
    embedding = await embedOne(`${p.name}. ${summary.anlati} Ürünler: ${products}`, orgId);
  } catch {
    embedding = null;
  }

  const sql = db();
  await sql`
    update manufacturer_profiles
    set narrative = ${summary.anlati}, published = true, updated_at = now(),
        embedding = ${embedding ? toVector(embedding) : null}::vector
    where org_id = ${orgId}`;
  await sql`update discovery_sessions set status = 'bitti', summary = ${sql.json(JSON.parse(JSON.stringify(summary)))}, updated_at = now()
            where org_id = ${orgId} and status = 'acik'`;
  await recomputeTrust(orgId);
  return { summary, meta };
}
