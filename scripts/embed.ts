// Embedding'leri doldurur: npm run embed
// HS kod açıklamaları ve yayındaki üretici anlatıları. Yalnızca embedding'i boş olan satırlar işlenir.
import "./_env";
import { embedBatch } from "@/lib/ai/embed";
import { embedModelId } from "@/lib/ai/client";
import { db, toVector } from "@/lib/db";

async function main() {
  const sql = db();
  console.log(`Embedding modeli: ${embedModelId()}`);

  const hs = await sql<{ code: string; description_tr: string }[]>`
    select code, description_tr from hs_codes where embedding is null order by code`;
  for (let i = 0; i < hs.length; i += 50) {
    const batch = hs.slice(i, i + 50);
    const vecs = await embedBatch(batch.map((h) => `HS ${h.code}: ${h.description_tr}`));
    for (let j = 0; j < batch.length; j++) {
      await sql`update hs_codes set embedding = ${toVector(vecs[j])}::vector where code = ${batch[j].code}`;
    }
  }
  console.log(`HS: ${hs.length} kod işlendi.`);

  const mf = await sql<{ org_id: string; text: string }[]>`
    select mp.org_id,
           o.name || '. ' || coalesce(mp.narrative, '') || ' Ürünler: ' ||
           coalesce((select string_agg(p.description, ', ') from products p where p.org_id = o.id), '') as text
    from manufacturer_profiles mp join organizations o on o.id = mp.org_id
    where mp.embedding is null and mp.narrative is not null`;
  for (let i = 0; i < mf.length; i += 50) {
    const batch = mf.slice(i, i + 50);
    const vecs = await embedBatch(batch.map((m) => m.text));
    for (let j = 0; j < batch.length; j++) {
      await sql`update manufacturer_profiles set embedding = ${toVector(vecs[j])}::vector where org_id = ${batch[j].org_id}`;
    }
  }
  console.log(`Üretici: ${mf.length} anlatı işlendi.`);
  await sql.end();
}

main().catch((e) => {
  console.error("❌ Embedding başarısız:", (e as Error).message);
  process.exit(1);
});
