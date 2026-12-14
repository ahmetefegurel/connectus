import type { ContractType, MatchResult, OperatorSignals } from "./index";

/**
 * GSMA Open Gateway (CAMARA) ağ geçidi adaptörü: SIM Swap ve KYC Match.
 *
 * Operatörler (Turkcell dahil) bu API'leri bir ağ geçidi ya da toplayıcı üzerinden açar. Yol ve sürümler ağ geçidine göre
 * değişebildiği için yapılandırılabilir; varsayılanlar CAMARA belgelerindeki biçimdir. Yetkilendirme (OAuth istemci kimliği,
 * CIBA ya da yetkilendirme kodu akışı) operatöre göre değişir; burada hazır bir erişim belirteci verilir.
 *
 * Hata ya da kapsam dışı numara karar verdirmez: supported=false döner, çağıran taraf "sinyal yok" diye işler.
 */
export interface CamaraConfig {
  baseUrl: string;
  /** Her çağrıda geçerli bir erişim belirteci döner */
  getToken: () => Promise<string>;
  simSwapPath?: string;
  kycMatchPath?: string;
  tenurePath?: string;
  callForwardingPath?: string;
  numberVerifyPath?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export class CamaraOperatorSignals implements OperatorSignals {
  name = "camara";
  private f: typeof fetch;
  constructor(private cfg: CamaraConfig) {
    this.f = cfg.fetch ?? fetch;
  }

  private async post(path: string, body: unknown): Promise<{ ok: boolean; status: number; json: Record<string, unknown> }> {
    const res = await this.f(`${this.cfg.baseUrl.replace(/\/$/, "")}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${await this.cfg.getToken()}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 4000),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, status: res.status, json };
  }

  async simSwapDate(phoneE164: string) {
    try {
      const r = await this.post(this.cfg.simSwapPath ?? "/sim-swap/v1/retrieve-date", { phoneNumber: phoneE164 });
      if (!r.ok) return { supported: false, latestSimChange: null };
      const raw = r.json.latestSimChange;
      return { supported: true, latestSimChange: typeof raw === "string" ? new Date(raw) : null };
    } catch {
      return { supported: false, latestSimChange: null };
    }
  }

  async kycMatch(phoneE164: string, input: { givenName: string; familyName: string }) {
    try {
      const r = await this.post(this.cfg.kycMatchPath ?? "/kyc-match/v0.3/match", { phoneNumber: phoneE164, ...input });
      if (!r.ok) return { supported: false, nameMatch: "not_available" as MatchResult };
      const given = r.json.givenNameMatch as MatchResult | undefined;
      const family = r.json.familyNameMatch as MatchResult | undefined;
      const nameMatch: MatchResult =
        given === "true" && family === "true" ? "true" : given === "false" || family === "false" ? "false" : "not_available";
      const scores = [r.json.givenNameMatchScore, r.json.familyNameMatchScore].filter((x): x is number => typeof x === "number");
      return { supported: true, nameMatch, ...(scores.length ? { nameMatchScore: Math.min(...scores) } : {}) };
    } catch {
      return { supported: false, nameMatch: "not_available" as MatchResult };
    }
  }

  async tenure(phoneE164: string, since: Date) {
    try {
      const r = await this.post(this.cfg.tenurePath ?? "/kyc-tenure/v0.1/check-tenure", { phoneNumber: phoneE164, tenureDate: since.toISOString().slice(0, 10) });
      if (!r.ok || typeof r.json.tenureDateCheck !== "boolean") return { supported: false, tenureDateCheck: false };
      const ct = r.json.contractType;
      return { supported: true, tenureDateCheck: r.json.tenureDateCheck, ...(ct === "PAYM" || ct === "PAYG" || ct === "Business" ? { contractType: ct as ContractType } : {}) };
    } catch {
      return { supported: false, tenureDateCheck: false };
    }
  }

  async callForwarding(phoneE164: string) {
    try {
      const r = await this.post(this.cfg.callForwardingPath ?? "/call-forwarding-signal/v0.3/unconditional-call-forwardings", { phoneNumber: phoneE164 });
      if (!r.ok || typeof r.json.active !== "boolean") return { supported: false, active: false };
      return { supported: true, active: r.json.active };
    } catch {
      return { supported: false, active: false };
    }
  }

  /**
   * Number Verification gerçekte kullanıcının cihazından başlayan ağ tabanlı yetkilendirmeyle alınan belirteç ister
   * (sunucudan sunucuya istemci kimliği yetmez). Bu adaptör belirteci getToken'dan alır; ön yüz akışı ağ geçidine göre eklenir.
   */
  async numberVerify(phoneE164: string) {
    try {
      const r = await this.post(this.cfg.numberVerifyPath ?? "/number-verification/v1/verify", { phoneNumber: phoneE164 });
      if (!r.ok || typeof r.json.devicePhoneNumberVerified !== "boolean") return { supported: false, verified: false };
      return { supported: true, verified: r.json.devicePhoneNumberVerified };
    } catch {
      return { supported: false, verified: false };
    }
  }
}
