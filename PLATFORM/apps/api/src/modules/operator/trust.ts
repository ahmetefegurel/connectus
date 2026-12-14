/**
 * Operatör güven profili: kredi geçmişi olmayan firmaya başlangıç limiti.
 *
 * Bankada ya da platformda geçmişi olmayan küçük atölyenin elindeki en uzun süreli kayıt çoğu zaman telefon hattıdır.
 * Operatör, GSMA Open Gateway (CAMARA) arayüzleriyle kişisel veri vermeden evet/hayır cevapları döner:
 *
 *  - Number Verification: bu işlemi yapan cihaz gerçekten bu numaraya mı bağlı (hesap ele geçirilmemiş)
 *  - KYC Tenure: hat 1 / 3 yıldan uzun süredir aynı abonede mi, hat türü kurumsal / faturalı / ön ödemeli mi
 *  - KYC Match: hattın operatör kaydındaki sahibi, firmada yetkili olarak kayıtlı kişi mi
 *
 * Üçü birlikte "bu kişi yıllardır aynı numarayı kullanıyor, numara gerçekten onda ve işlemi kendisi yapıyor" der. Bu,
 * ödeme geçmişi değil, kimlik ve süreklilik sinyalidir; bu yüzden yalnızca başlangıç limitini büyütür ve platformda
 * sipariş geçmişi oluştukça devreden çıkar (bkz. VADE_POLICY.operatorThinFileOrders).
 *
 * Kurallar açık ve başlangıç değerleridir; çarpanlar finansman ortağının gerçek geri ödeme verisiyle ayarlanmalıdır.
 * Sorgu açık rızaya bağlıdır (operator_kredi). SIM değişikliği ve arama yönlendirme kontrolü ise güvenlik içindir,
 * rızadan bağımsız yapılır (signals.ts).
 */
import { and, desc, eq, gte } from "drizzle-orm";
import { auditLog, users } from "../../db/schema";
import type { ContractType, OperatorSignals } from "../../integrations";
import { audit, type DbOrTx } from "../../lib/core";
import { hasConsent } from "../consent/service";
import { checkHolder, maskPhone, toE164, type HolderCheck } from "./signals";

const DAY = 86_400_000;
const YEAR = 365 * DAY;

export const TRUST_POLICY = {
  /** Güçlü: numara doğrulanmış, hat sahibi eşleşiyor, 3+ yıllık faturalı ya da kurumsal hat */
  strongYears: 3,
  strongFactor: 2,
  /** Orta: numara doğrulanmış, hat sahibi çelişmiyor, 1+ yıllık hat */
  mediumYears: 1,
  mediumFactor: 1.4,
  /** Numara doğrulaması bu kadar gün geçerli */
  verifyValidDays: 90,
};

export const NUMBER_VERIFIED = "LINE_NUMBER_VERIFIED";

export type TrustLevel = "guclu" | "orta" | "yok";
export type Tenure = "3y+" | "1y+" | "1y-" | "bilinmiyor";

export interface OperatorTrust {
  level: TrustLevel;
  /** Başlangıç limitinin çarpanı (yok: 1) */
  factor: number;
  /** Kısa özet, limit gerekçesinde parantez içinde: "numara doğrulandı, 3+ yıllık kurumsal hat" */
  text: string;
  consent: boolean;
  phone: string | null;
  verified: { ok: boolean; at: string } | null;
  tenure: Tenure;
  contract: ContractType | null;
  holder: HolderCheck["result"] | null;
  /** Alıcının yapabileceği bir sonraki adım (yoksa null) */
  next: "rıza" | "telefon" | "dogrula" | null;
  /** Her sinyalin tek cümlelik durumu (arayüzde liste) */
  checks: { label: string; ok: boolean | null; text: string }[];
}

const CONTRACT_LABEL: Record<ContractType, string> = { Business: "kurumsal", PAYM: "faturalı", PAYG: "ön ödemeli" };
const TENURE_LABEL: Record<Tenure, string> = { "3y+": "3 yıldan uzun", "1y+": "1 ila 3 yıl", "1y-": "1 yıldan kısa", bilinmiyor: "öğrenilemedi" };

/** Saf karar: sinyallerden seviye ve çarpan (testlenebilir, ağ çağrısı yok) */
export function trustLevel(s: { verified: boolean; tenure: Tenure; contract: ContractType | null; holder: HolderCheck["result"] | null }, p = TRUST_POLICY) {
  const strongContract = s.contract === "Business" || s.contract === "PAYM";
  if (s.verified && s.holder === "true" && s.tenure === "3y+" && strongContract) return { level: "guclu" as const, factor: p.strongFactor };
  if (s.verified && s.holder !== "false" && (s.tenure === "3y+" || s.tenure === "1y+")) return { level: "orta" as const, factor: p.mediumFactor };
  return { level: "yok" as const, factor: 1 };
}

async function lastVerification(db: DbOrTx, userId: string, now: Date, p = TRUST_POLICY) {
  const [row] = await db
    .select({ data: auditLog.data, at: auditLog.createdAt })
    .from(auditLog)
    .where(and(eq(auditLog.action, NUMBER_VERIFIED), eq(auditLog.entityId, userId), gte(auditLog.createdAt, new Date(now.getTime() - p.verifyValidDays * DAY))))
    .orderBy(desc(auditLog.createdAt))
    .limit(1);
  return row ? { ok: row.data.ok === true, at: row.at.toISOString() } : null;
}

async function tenureOf(op: OperatorSignals, e164: string, now: Date, p = TRUST_POLICY): Promise<{ tenure: Tenure; contract: ContractType | null }> {
  if (!op.tenure) return { tenure: "bilinmiyor", contract: null };
  const at = (years: number) => new Date(now.getTime() - years * YEAR);
  const long = await op.tenure(e164, at(p.strongYears)).catch(() => ({ supported: false, tenureDateCheck: false, contractType: undefined }));
  if (!long.supported) return { tenure: "bilinmiyor", contract: null };
  if (long.tenureDateCheck) return { tenure: "3y+", contract: long.contractType ?? null };
  const mid = await op.tenure(e164, at(p.mediumYears)).catch(() => ({ supported: false, tenureDateCheck: false, contractType: undefined }));
  return { tenure: mid.supported && mid.tenureDateCheck ? "1y+" : "1y-", contract: long.contractType ?? mid.contractType ?? null };
}

/** Alıcının (işlemi yapan kullanıcının) operatör güven profili. Rıza yoksa operatöre hiç sorulmaz. */
export async function operatorTrust(db: DbOrTx, op: OperatorSignals, actor: { userId: string }, now: Date): Promise<OperatorTrust> {
  const [u] = await db.select({ phone: users.phone, fullName: users.fullName }).from(users).where(eq(users.id, actor.userId));
  const e164 = toE164(u?.phone);
  const empty = (next: OperatorTrust["next"], consent: boolean, text: string): OperatorTrust => ({
    level: "yok",
    factor: 1,
    text,
    consent,
    phone: e164 ? maskPhone(e164) : null,
    verified: null,
    tenure: "bilinmiyor",
    contract: null,
    holder: null,
    next,
    checks: [],
  });
  const consent = await hasConsent(db, actor.userId, "operator_kredi");
  if (!consent) return empty("rıza", false, "operatör sorgusu için rıza verilmedi");
  if (!e164 || !u) return empty("telefon", true, "kayıtlı cep telefonu yok");

  const verified = await lastVerification(db, actor.userId, now);
  const { tenure, contract } = await tenureOf(op, e164, now);
  const holder = await checkHolder(op, { fullName: u.fullName, phone: u.phone });
  const { level, factor } = trustLevel({ verified: !!verified?.ok, tenure, contract, holder: holder.result });

  const parts = [
    verified?.ok ? "numara doğrulandı" : null,
    tenure === "3y+" || tenure === "1y+" ? `${tenure === "3y+" ? "3+" : "1+"} yıllık${contract ? ` ${CONTRACT_LABEL[contract]}` : ""} hat` : null,
    holder.result === "true" ? "hat sahibi eşleşti" : null,
  ].filter(Boolean);
  const checks: OperatorTrust["checks"] = [
    {
      label: "Numara doğrulaması",
      ok: verified ? verified.ok : null,
      text: verified ? (verified.ok ? "Bu cihazın numarası operatörde doğrulandı" : "Numara bu cihazda doğrulanamadı") : "Henüz doğrulanmadı",
    },
    {
      label: "Hat süresi ve türü",
      ok: tenure === "bilinmiyor" ? null : tenure !== "1y-",
      text: `Hat ${TENURE_LABEL[tenure]} süredir aynı abonede${contract ? `, ${CONTRACT_LABEL[contract]}` : ""}`,
    },
    { label: "Hat sahibi", ok: holder.result === "true" ? true : holder.result === "false" ? false : null, text: holder.text },
  ];
  return {
    level,
    factor,
    text: parts.length ? parts.join(", ") : "operatör sinyali zayıf",
    consent,
    phone: maskPhone(e164),
    verified,
    tenure,
    contract,
    holder: holder.result,
    next: verified?.ok ? null : "dogrula",
    checks,
  };
}

/**
 * Numara doğrulaması (CAMARA Number Verification). Gerçekte kullanıcının telefonundaki mobil veri bağlantısıyla, SMS kodu
 * olmadan yapılır; prototipte operatör adaptörü (sahte ya da ağ geçidi) çağrılır. Sonuç denetim kaydına yazılır ve
 * TRUST_POLICY.verifyValidDays gün geçerlidir.
 */
export async function verifyNumber(db: DbOrTx, op: OperatorSignals, actor: { userId: string }) {
  const [u] = await db.select({ phone: users.phone }).from(users).where(eq(users.id, actor.userId));
  const e164 = toE164(u?.phone);
  if (!e164) return { ok: false, supported: false, reason: "Kayıtlı cep telefonu yok" };
  if (!op.numberVerify) return { ok: false, supported: false, reason: "Operatör ağ geçidi numara doğrulamasını desteklemiyor" };
  const r = await op.numberVerify(e164).catch(() => ({ supported: false, verified: false }));
  if (!r.supported) return { ok: false, supported: false, reason: "Operatörden cevap alınamadı" };
  await audit(db, actor.userId, NUMBER_VERIFIED, "user", actor.userId, { ok: r.verified, masked: maskPhone(e164) });
  return { ok: r.verified, supported: true, reason: r.verified ? null : "Numara bu cihazda doğrulanamadı; telefonunuzun mobil verisiyle tekrar deneyin" };
}
