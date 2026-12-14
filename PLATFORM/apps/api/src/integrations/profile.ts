/**
 * Hangi adaptörlerin kullanılacağı ortam değişkeninden seçilir; ayrı bir kod dalı tutulmaz.
 *
 *   ENTEGRASYON_PROFILI=turkcell  → Paycell + Financell + BiP (varsayılan)
 *   ENTEGRASYON_PROFILI=genel     → adı verilmemiş ödeme kuruluşu ve finansman ortağı, bildirim yalnızca kayıt
 *
 * Webhook anahtarları: PSP_WEBHOOK_SECRET, FINANSMAN_WEBHOOK_SECRET. Geliştirmede verilmezse sabit geliştirme anahtarı
 * kullanılır; prod'da ikisi de zorunludur (repo herkese açıkken sabit anahtar herkesin elinde olur).
 */
import { DEV_WEBHOOK_SECRET, MockFinancingPartner, MockNotifier, MockPsp, type Integrations } from "./index";
import { FinancellPartner, PaycellPsp, SimulatedBip } from "./turkcell";

export type IntegrationProfile = "turkcell" | "genel";

export function integrationProfile(env: NodeJS.ProcessEnv = process.env): IntegrationProfile {
  const v = (env.ENTEGRASYON_PROFILI ?? "turkcell").trim().toLowerCase();
  if (v !== "turkcell" && v !== "genel") throw new Error(`ENTEGRASYON_PROFILI "turkcell" ya da "genel" olmalı (verilen: ${v})`);
  return v;
}

/** Ödeme, finansman ve bildirim adaptörlerini profile göre `base`'in üstüne koyar (kargo, mükellef, operatör aynen kalır) */
export function applyIntegrationProfile(base: Integrations, opts: { production: boolean; env?: NodeJS.ProcessEnv }): Integrations {
  const env = opts.env ?? process.env;
  const profile = integrationProfile(env);
  const secret = (key: string) => {
    const v = env[key]?.trim();
    if (v) return v;
    if (opts.production) throw new Error(`${key} prod ortamında ayarlanmalı`);
    return DEV_WEBHOOK_SECRET;
  };
  const psp = secret("PSP_WEBHOOK_SECRET");
  const fin = secret("FINANSMAN_WEBHOOK_SECRET");
  if (profile === "turkcell") {
    return { ...base, psp: new PaycellPsp(psp), financing: new FinancellPartner(fin), notifier: new SimulatedBip() };
  }
  return { ...base, psp: new MockPsp(psp), financing: new MockFinancingPartner(fin), notifier: new MockNotifier() };
}

/** Arayüz için adlar: kimin ödeme aldığı, vadeyi kimin karşıladığı, bildirimin hangi kanaldan gittiği */
export function integrationLabels(i: Integrations) {
  // Ödeme, finansman ve bildirim adaptörlerinin hepsi şimdilik simülasyon; operatör sinyali OPERATOR_API_BASE ile gerçek olabilir
  const part = (a: { name: string; label?: string }) => ({ name: a.name, label: a.label ?? a.name, simulated: true });
  return {
    payment: part(i.psp),
    financing: part(i.financing),
    notifier: part(i.notifier),
    operator: { name: i.operator.name, simulated: i.operator.name !== "camara" },
  };
}
