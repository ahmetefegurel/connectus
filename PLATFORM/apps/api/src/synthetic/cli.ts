/**
 * npm run synth — sentetik sohbet setini üretir, kalite raporunu yazar.
 *   data/synthetic/conversations.jsonl   tüm sohbetler (satır başına bir JSON)
 *   data/synthetic/quality.json          okumadan denetim raporu
 *   data/synthetic/ornekler.md           her sonuç türünden bir örnek (insan gözüyle 5 dakikalık kontrol)
 * Seçenekler: --total 1600 --seed 20261205
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { generateDataset } from "./generate";
import { qualityReport } from "./quality";

const arg = (k: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const out = join(dirname(fileURLToPath(import.meta.url)), "../../data/synthetic");
mkdirSync(out, { recursive: true });

const data = generateDataset({ total: Number(arg("total") ?? 1600), seed: Number(arg("seed") ?? 20261205) });
writeFileSync(join(out, "conversations.jsonl"), data.map((c) => JSON.stringify(c)).join("\n") + "\n");
const q = qualityReport(data);
writeFileSync(join(out, "quality.json"), JSON.stringify(q, null, 2));

const hhmm = (min: number) => (min < 1440 ? `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}` : `+${Math.floor(min / 1440)}g`);
const md = [
  "# Sentetik sohbet örnekleri",
  "",
  `Toplam ${q.total} sohbet. Her sonuç türünden bir örnek; ★ dönüm noktası.`,
  "",
  ...q.samples.flatMap((s) => {
    const c = data.find((x) => x.id === s.id)!;
    return [
      `## ${s.outcome} · ${s.reason} — ${c.id}`,
      `_${c.buyer.type}, ${c.buyer.city} · ${c.quantity} adet ${c.productTitle} · alıcı önceliği: ${c.buyer.priority}_`,
      "",
      ...c.messages.map((m, i) => `- \`${hhmm(m.at)}\` **${m.from === "buyer" ? "Alıcı" : "Satıcı"}:** ${m.text}${i === c.turningPoint ? " ★" : ""}`),
      "",
    ];
  }),
].join("\n");
writeFileSync(join(out, "ornekler.md"), md);

const pct = (x: number) => `%${(x * 100).toFixed(1)}`;
console.log(`${q.total} sohbet, ${q.messages.total} mesaj → ${out}`);
for (const [k, v] of Object.entries(q.outcomes)) console.log(`  ${v.ok ? "✓" : "✗"} ${k.padEnd(10)} ${pct(v.share).padStart(6)}  hedef ${v.target}`);
console.log(`  ${q.returnShareOfOrders.ok ? "✓" : "✗"} iade/sipariş ${pct(q.returnShareOfOrders.value)}  hedef ${q.returnShareOfOrders.target}`);
console.log(`  çeşitlilik: distinct-1 ${q.diversity.distinct1}, distinct-2 ${q.diversity.distinct2}, açılış çeşitliliği ${pct(q.diversity.openingVariety)}, yakın kopya ${pct(q.diversity.nearDuplicateConversationShare)}`);
console.log(`  ${q.leakage.ok ? "✓" : "✗"} sızıntı: en iyi tek kelime "${q.leakage.token}" ${pct(q.leakage.bestSingleTokenAccuracy)} (çoğunluk ${pct(q.leakage.majorityBaseline)})`);
