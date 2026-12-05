// Tohum verisi: npm run seed
// HS kodları (embedding'ler korunur) + kurgusal üreticiler ve alıcılar. Demo firmaları her seferinde baştan yazılır.
import "./_env";
import { readFileSync } from "node:fs";
import { db } from "@/lib/db";
import { profileCompleteness, trustScore } from "@/lib/match/trust";
import type { ManufacturerFields } from "@/lib/match/types";

type SeedManufacturer = {
  slug: string;
  name: string;
  city: string;
  district: string;
  persona: string | null;
  published: boolean;
  identity_verified: boolean;
  products: { description: string; hs6: string }[];
  fields: ManufacturerFields;
  narrative: string | null;
  /** Bu üretici talebe uyarsa otomatik eklenen örnek teklif (rakip teklif tohumu) */
  demo_teklif?: { birim_fiyat_tl: number; termin_gun: number; not: string };
  trust: { kimlik_dogrulandi: boolean; tutarlilik: number; sertifika_gecerlilik: number; doluluk: number };
};
type SeedBuyer = { slug: string; name: string; city: string; district: string; persona?: string; segment: string };

const read = <T>(p: string): T => JSON.parse(readFileSync(p, "utf8"));

async function main() {
  const sql = db();
  // Şema güncellemesi (eski kurulumlar için): rakip teklif tohumu sütunu
  await sql`alter table manufacturer_profiles add column if not exists demo_offer jsonb`;

  const hs = read<{ code: string; description: string }[]>("seed/hs_codes.json");
  for (const h of hs) {
    await sql`
      insert into hs_codes (code, description_tr) values (${h.code}, ${h.description})
      on conflict (code) do update set description_tr = excluded.description_tr,
        embedding = case when hs_codes.description_tr = excluded.description_tr then hs_codes.embedding else null end`;
  }

  const { manufacturers } = read<{ manufacturers: SeedManufacturer[] }>("seed/manufacturers.json");
  const { buyers } = read<{ buyers: SeedBuyer[] }>("seed/buyers.json");

  await sql.begin(async (tx) => {
    await tx`delete from organizations where is_demo = true`; // cascade: profiller, ürünler, belgeler, eşleşmeler, teklifler

    for (const m of manufacturers) {
      const [org] = await tx<{ id: string }[]>`
        insert into organizations (name, city, district, kind, identity_status, persona, is_demo)
        values (${m.name}, ${m.city}, ${m.district}, 'uretici', ${m.identity_verified ? "dogrulandi" : "beyan"}, ${m.persona}, true)
        returning id`;
      const completeness = profileCompleteness(m.fields);
      const g = trustScore({
        identityVerified: m.trust.kimlik_dogrulandi,
        consistency: m.trust.tutarlilik,
        certValidity: m.trust.sertifika_gecerlilik,
        completeness,
      });
      await tx`
        insert into manufacturer_profiles (org_id, fields, narrative, trust_score, published, demo_offer)
        values (${org.id}, ${tx.json(JSON.parse(JSON.stringify(m.fields)))}, ${m.narrative}, ${g}, ${m.published},
                ${m.demo_teklif ? tx.json(m.demo_teklif) : null})`;
      for (const p of m.products) {
        await tx`insert into products (org_id, description, hs6, hs_confidence, confirmed)
                 values (${org.id}, ${p.description}, ${p.hs6}, 1, true)`;
      }
    }

    for (const b of buyers) {
      await tx`
        insert into organizations (name, city, district, kind, identity_status, persona, is_demo)
        values (${b.name}, ${b.city}, ${b.district}, 'alici', 'dogrulandi', ${b.persona ?? null}, true)`;
    }
  });

  const [c] = await sql<{ hs: number; m: number; b: number; pub: number }[]>`
    select (select count(*) from hs_codes)::int as hs,
           (select count(*) from organizations where kind = 'uretici')::int as m,
           (select count(*) from organizations where kind = 'alici')::int as b,
           (select count(*) from manufacturer_profiles where published)::int as pub`;
  console.log(`Tohum yüklendi: ${c.hs} HS kodu, ${c.m} üretici (${c.pub} yayında), ${c.b} alıcı.`);
  console.log("Sıradaki adım: npm run embed (anahtar gerekir; yoksa HS araması kelime eşleşmesiyle çalışır).");
  await sql.end();
}

main().catch((e) => {
  console.error("❌ Tohum yüklenemedi:", (e as Error).message);
  process.exit(1);
});
