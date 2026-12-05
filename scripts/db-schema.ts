// Şemayı veritabanına kurar: npm run db:schema
// --reset: önce tüm ConnectUs tablolarını siler (yalnızca demo verisi varken kullan).
import "./_env";
import { readFileSync } from "node:fs";
import { embedDim } from "@/lib/ai/client";
import { db } from "@/lib/db";

const TABLES = [
  "llm_calls", "badges", "offers", "matches", "rfqs", "discovery_sessions",
  "documents", "hs_codes", "products", "manufacturer_profiles", "organizations",
];

async function main() {
  const sql = db();
  if (process.argv.includes("--reset")) {
    await sql.unsafe(`drop table if exists ${TABLES.join(", ")} cascade`);
    console.log("Tablolar silindi.");
  }
  const ddl = readFileSync("db/schema.sql", "utf8").replaceAll("{{EMBED_DIM}}", String(embedDim()));
  await sql.unsafe(ddl);
  const rows = await sql<{ table_name: string }[]>`
    select table_name from information_schema.tables
    where table_schema = 'public' and table_name in ${sql(TABLES)} order by table_name`;
  console.log(`Şema kuruldu (vector(${embedDim()})): ${rows.length}/${TABLES.length} tablo → ${rows.map((r) => r.table_name).join(", ")}`);
  await sql.end();
}

main().catch((e) => {
  console.error("❌ Şema kurulamadı:", (e as Error).message);
  process.exit(1);
});
