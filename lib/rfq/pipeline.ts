// Alıcı talebinin uçtan uca akışı: ayrıştır → HS öner → kaydet → eşleştir.
// Hem /api/rfq hem de terminaldeki demo betiği bunu kullanır.
import { embedOne } from "@/lib/ai/embed";
import { formatHs, suggestHs, type HsCandidate, type HsPick } from "@/lib/ai/hs";
import { parseRfq, type StepMeta } from "@/lib/ai/rfq";
import type { Rfq } from "@/lib/ai/schemas";
import { db } from "@/lib/db";
import { addSampleOffers } from "@/lib/offers";
import { runMatching, type MatchResult, type RejectedResult } from "@/lib/match/engine";
import type { MatchRequest } from "@/lib/match/types";

export type RfqPipelineResult = {
  rfqId: string;
  rfq: Rfq;
  hs: { picks: HsPick[]; candidates: HsCandidate[]; retrieval: "vektor" | "kelime" };
  matches: MatchResult[];
  rejected: RejectedResult[];
  steps: { rfq: StepMeta; hs: StepMeta; explain: StepMeta; embedding: "var" | "yok" };
  totalMs: number;
};

export function toMatchRequest(rfq: Rfq, picks: HsPick[]): MatchRequest {
  // Ana kod + aynı fasıldaki güveni yüksek diğer kodlar (ör. tişört ve polo aynı anda; kumaş ile giysi asla)
  const chapter = picks[0]?.code.slice(0, 2);
  const hs6 = picks
    .filter((p, i) => i === 0 || (p.confidence >= 0.6 && p.code.slice(0, 2) === chapter))
    .map((p) => p.code);
  return {
    hs6,
    quantity: rfq.miktar,
    period: rfq.periyot,
    certifications: rfq.sertifikalar,
    deliveryCity: rfq.teslimSehri,
    leadTimeDays: rfq.terminGun,
  };
}

export function rfqSummary(rfq: Rfq, picks: HsPick[]): string {
  const parts = [
    rfq.miktar != null ? `${rfq.miktar.toLocaleString("tr-TR")} ${rfq.birim}${rfq.periyot === "aylik" ? "/ay" : ""}` : null,
    rfq.urun,
    rfq.urunDetay,
    picks[0] ? `HS ${formatHs(picks[0].code)}` : null,
    rfq.sertifikalar.length ? rfq.sertifikalar.join(", ") : null,
    rfq.teslimSehri ? `teslim ${rfq.teslimSehri}` : null,
    rfq.terminGun ? `${rfq.terminGun} gün` : null,
  ];
  return parts.filter(Boolean).join(", ");
}

async function demoBuyerId(): Promise<string | null> {
  const rows = await db()<{ id: string }[]>`
    select id from organizations where kind in ('alici', 'ikisi') order by (persona = 'kerem') desc nulls last, created_at limit 1`;
  return rows[0]?.id ?? null;
}

export async function runRfqPipeline(text: string, buyerOrgId?: string | null): Promise<RfqPipelineResult> {
  const t0 = performance.now();
  const sql = db();

  const parsed = await parseRfq(text);
  const query = [parsed.rfq.hsArama, parsed.rfq.urun, parsed.rfq.urunDetay].filter(Boolean).join(", ");
  const hs = await suggestHs(query);

  let embedding: number[] | null = null;
  try {
    embedding = await embedOne(`${parsed.rfq.urun}. ${parsed.rfq.urunDetay ?? ""}. ${text}`);
  } catch {
    embedding = null; // anlamsal benzerlik nötr (0,5) kalır
  }

  const buyer = buyerOrgId ?? (await demoBuyerId());
  const [row] = await sql<{ id: string }[]>`
    insert into rfqs (buyer_org_id, raw_text, structured, hs_candidates, embedding, anonymous)
    values (${buyer}, ${text}, ${sql.json(JSON.parse(JSON.stringify(parsed.rfq)))},
            ${sql.json(JSON.parse(JSON.stringify(hs.picks)))},
            ${embedding ? `[${embedding.join(",")}]` : null}::vector, true)
    returning id`;

  const req = toMatchRequest(parsed.rfq, hs.picks);
  const matched = await runMatching({
    rfqId: row.id,
    req,
    rfqSummary: rfqSummary(parsed.rfq, hs.picks),
    rfqEmbedding: embedding,
  });
  await addSampleOffers(row.id, matched.matches.map((m) => m.orgId));

  return {
    rfqId: row.id,
    rfq: parsed.rfq,
    hs: { picks: hs.picks, candidates: hs.candidates, retrieval: hs.retrieval },
    matches: matched.matches,
    rejected: matched.rejected,
    steps: { rfq: parsed.meta, hs: hs.meta, explain: matched.explainMeta, embedding: embedding ? "var" : "yok" },
    totalMs: Math.round(performance.now() - t0),
  };
}
