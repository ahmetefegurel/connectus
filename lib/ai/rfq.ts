// RFQ ayrıştırma: önce model (varsayılan Muse Glimmer, yedeği Claude), ikisi de düşerse kural tabanlı ayrıştırıcı.
import { heuristicRfq } from "@/lib/rfq/heuristic";
import { RFQ_PROMPT } from "./prompts";
import { runStructured, type CallMeta } from "./run";
import { Rfq } from "./schemas";

export type StepMeta = (CallMeta & { source: "model" }) | { source: "kural"; error: string };

export async function parseRfq(text: string): Promise<{ rfq: Rfq; meta: StepMeta }> {
  try {
    const { output, meta } = await runStructured({
      task: "rfq",
      schema: Rfq,
      instructions: RFQ_PROMPT.text,
      promptVersion: RFQ_PROMPT.version,
      prompt: `<talep>${text}</talep>`,
      logInput: { text },
    });
    return { rfq: output, meta: { ...meta, source: "model" } };
  } catch (e) {
    return { rfq: heuristicRfq(text), meta: { source: "kural", error: (e as Error).message } };
  }
}
