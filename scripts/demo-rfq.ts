// Alıcı akışını terminalden dener: npm run demo:rfq -- "talep cümlesi"
import "./_env";
import { formatHs } from "@/lib/ai/hs";
import { db } from "@/lib/db";
import { runRfqPipeline } from "@/lib/rfq/pipeline";

const DEMO = "Ayda 5.000 adet %100 pamuk baskılı basic tişört, OEKO-TEX sertifikalı, teslim İstanbul, 6 hafta.";

async function main() {
  const text = process.argv.slice(2).join(" ").trim() || DEMO;
  console.log(`Talep: ${text}\n`);
  const r = await runRfqPipeline(text);

  const src = (s: { source: string } & Partial<{ model: string; latencyMs: number; error: string }>) =>
    s.source === "model" ? `${s.model}, ${s.latencyMs} ms` : `kural yedeği (${s.error?.slice(0, 80)})`;

  console.log(`Ayrıştırma [${src(r.steps.rfq)}]`);
  console.log(JSON.stringify(r.rfq, null, 1));
  console.log(`\nHS [${src(r.steps.hs)} · arama: ${r.hs.retrieval}]`);
  for (const p of r.hs.picks) console.log(`  ${formatHs(p.code)}  ${p.description}  (güven ${p.confidence}) — ${p.reason}`);
  console.log(`\nUygun üreticiler: ${r.matches.length} [gerekçe: ${src(r.steps.explain)}]`);
  for (const m of r.matches) console.log(`  S=${m.score}  G=${m.trustScore}  ${m.name} (${m.city})\n         ${m.why}`);
  console.log(`\nElenenler: ${r.rejected.length}`);
  for (const x of r.rejected) console.log(`  ✗ ${x.name}: ${x.reasons.join("; ")}`);
  console.log(`\nToplam ${r.totalMs} ms · rfq_id ${r.rfqId}`);
  await db().end();
}

main().catch((e) => {
  console.error("❌", (e as Error).message);
  process.exit(1);
});
