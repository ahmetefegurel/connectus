/**
 * Operatör sinyali: hesaba bağlı telefon hattından gelen iki sinyal (GSMA Open Gateway / CAMARA).
 *
 *  1. SIM değişikliği (SIM Swap): dolandırıcı önce kurbanın numarasını yeni bir SIM'e taşır, SMS kodlarıyla hesabı ele geçirir,
 *     sonra parayı kendine çevirir. B2B pazaryerinde bu iki yerde olur: satıcının IBAN'ını değiştirip ödemeleri almak ve
 *     alıcının hesabından vadeli (sonra ödenecek) sipariş vermek. Son 72 saatte SIM'i değişen hatla bu iki işlem durur.
 *  2. Hat sahibi eşleşmesi (KYC Match): satıcı başvurusundaki yetkili adı, telefonun operatör kaydındaki sahibiyle aynı mı.
 *     Operatör adı söylemez, yalnızca eşleşip eşleşmediğini (ve benzerlik puanını) döner.
 *
 * Sinyal yoksa (telefon yok, numara kapsam dışı, ağ geçidine ulaşılamadı) hiçbir şey engellenmez: karar diğer kontrollere kalır.
 */
import { eq } from "drizzle-orm";
import { users } from "../../db/schema";
import type { MatchResult, OperatorSignals } from "../../integrations";
import type { DbOrTx } from "../../lib/core";

export const LINE_POLICY = {
  /** SIM değişikliğinden sonra hassas işlemlerin kapalı kaldığı süre */
  holdHours: 72,
  /** Bu süre içindeki değişiklik "dikkat": işlem durmaz, vade limiti yarıya iner */
  watchDays: 30,
  /** Vade limitinin dikkat döneminde çarpanı */
  watchLimitFactor: 0.5,
};

export type LineLevel = "temiz" | "dikkat" | "yuksek" | "bilinmiyor";
const HOUR = 3_600_000;

export interface LineCheck {
  /** Maskeli numara (tam numara yanıtta dönmez) */
  masked: string | null;
  level: LineLevel;
  /** Seviyenin tek cümlelik nedeni */
  text: string;
  simChangedAt: string | null;
  hoursSinceSwap: number | null;
  /** Bu seviyede kapalı olan işlemler */
  restrictions: string[];
  /** Seviyeyi belirleyen sinyal: SIM değişikliği ya da arama yönlendirme (yalnızca dikkat/yüksek seviyede) */
  cause?: "sim" | "yonlendirme";
  /** Koşulsuz arama yönlendirme açık mı (operatör desteklemiyorsa null) */
  forwarding?: boolean | null;
}

/** 05xx, 5xx, 905xx, +90 5xx biçimlerini E.164'e çevirir; Türkiye cep numarası değilse null */
export function toE164(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const d = raw.replace(/\D/g, "");
  const local = d.startsWith("90") && d.length === 12 ? d.slice(2) : d.startsWith("0") && d.length === 11 ? d.slice(1) : d;
  return /^5\d{9}$/.test(local) ? `+90${local}` : null;
}

export function maskPhone(e164: string): string {
  const l = e164.slice(3);
  return `+90 ${l.slice(0, 3)} *** ** ${l.slice(8)}`;
}

const agoText = (hours: number) => (hours < 48 ? `${Math.max(1, Math.round(hours))} saat` : `${Math.round(hours / 24)} gün`);

export function lineLevel(simChangedAt: Date | null, now: Date, p = LINE_POLICY): Pick<LineCheck, "level" | "text" | "hoursSinceSwap" | "restrictions"> {
  if (!simChangedAt) return { level: "temiz", text: "İzlenen dönemde SIM değişikliği yok", hoursSinceSwap: null, restrictions: [] };
  const h = Math.max(0, (now.getTime() - simChangedAt.getTime()) / HOUR);
  if (h < p.holdHours)
    return {
      level: "yuksek",
      text: `Hatta ${agoText(h)} önce SIM değişikliği yapılmış`,
      hoursSinceSwap: Math.round(h),
      restrictions: ["IBAN değişikliği", "Vadeli alım"],
    };
  if (h < p.watchDays * 24)
    return { level: "dikkat", text: `Hatta ${agoText(h)} önce SIM değişikliği yapılmış`, hoursSinceSwap: Math.round(h), restrictions: [] };
  return { level: "temiz", text: `Son SIM değişikliği ${agoText(h)} önce`, hoursSinceSwap: Math.round(h), restrictions: [] };
}

/** Bir telefon numarasının SIM sinyali. Telefon yoksa, kapsam dışıysa ya da ağ geçidi cevap vermezse "bilinmiyor". */
export async function checkLine(op: OperatorSignals, rawPhone: string | null | undefined, now: Date): Promise<LineCheck> {
  const e164 = toE164(rawPhone);
  if (!e164) return { masked: null, level: "bilinmiyor", text: "Kayıtlı cep telefonu yok", simChangedAt: null, hoursSinceSwap: null, restrictions: [] };
  const r = await op.simSwapDate(e164).catch(() => ({ supported: false, latestSimChange: null }));
  if (!r.supported)
    return { masked: maskPhone(e164), level: "bilinmiyor", text: "Operatörden sinyal alınamadı", simChangedAt: null, hoursSinceSwap: null, restrictions: [] };
  const sim: LineCheck = { masked: maskPhone(e164), simChangedAt: r.latestSimChange?.toISOString() ?? null, ...lineLevel(r.latestSimChange, now) };
  if (sim.level === "yuksek" || sim.level === "dikkat") sim.cause = "sim";
  // Arama yönlendirme: doğrulama araması dolandırıcıya gider. Açıkken hassas işlemler durur, kapatılınca hemen açılır.
  if (!op.callForwarding) return sim;
  const f = await op.callForwarding(e164).catch(() => ({ supported: false, active: false }));
  sim.forwarding = f.supported ? f.active : null;
  if (f.supported && f.active && sim.level !== "yuksek")
    return { ...sim, level: "yuksek", cause: "yonlendirme", text: "Hatta koşulsuz arama yönlendirme açık", restrictions: ["IBAN değişikliği", "Vadeli alım"] };
  return sim;
}


export async function checkUserLine(db: DbOrTx, op: OperatorSignals, userId: string, now: Date): Promise<LineCheck> {
  const [u] = await db.select({ phone: users.phone }).from(users).where(eq(users.id, userId));
  return checkLine(op, u?.phone, now);
}

const RANK: Record<LineLevel, number> = { yuksek: 0, dikkat: 1, temiz: 2, bilinmiyor: 3 };
export const worstLine = (checks: LineCheck[]): LineCheck | null => [...checks].sort((a, b) => RANK[a.level] - RANK[b.level])[0] ?? null;

/** Firmanın tüm kullanıcılarının hatları arasında en riskli olanı */
export async function orgLine(db: DbOrTx, op: OperatorSignals, orgId: string, now: Date): Promise<LineCheck | null> {
  const people = await db.select({ phone: users.phone }).from(users).where(eq(users.orgId, orgId));
  return worstLine(await Promise.all(people.map((p) => checkLine(op, p.phone, now))));
}

/** "Ayşe Nur Öztürk" → ad "Ayşe Nur", soyad "Öztürk" */
export function splitName(full: string): { givenName: string; familyName: string } {
  const parts = full.trim().split(/\s+/);
  if (parts.length < 2) return { givenName: parts[0] ?? "", familyName: "" };
  return { givenName: parts.slice(0, -1).join(" "), familyName: parts[parts.length - 1]! };
}

export interface HolderCheck {
  result: MatchResult | "telefon_yok" | "kapsam_disi";
  score: number | null;
  text: string;
}

/** Yetkili kişinin adı hat sahibinin operatör kaydıyla eşleşiyor mu */
export async function checkHolder(op: OperatorSignals, person: { fullName: string; phone: string | null }): Promise<HolderCheck> {
  const e164 = toE164(person.phone);
  if (!e164) return { result: "telefon_yok", score: null, text: `${person.fullName}: kayıtlı cep telefonu yok` };
  const r = await op.kycMatch(e164, splitName(person.fullName)).catch(() => ({ supported: false, nameMatch: "not_available" as MatchResult, nameMatchScore: undefined }));
  if (!r.supported) return { result: "kapsam_disi", score: null, text: `${person.fullName}: hat sahibi operatörden sorgulanamadı` };
  if (r.nameMatch === "true") return { result: "true", score: 100, text: `${person.fullName}: hat bu kişi adına kayıtlı` };
  if (r.nameMatch === "false")
    return {
      result: "false",
      score: r.nameMatchScore ?? null,
      text: `${person.fullName}: hat başka biri adına kayıtlı${r.nameMatchScore != null ? ` (ad benzerliği %${r.nameMatchScore})` : ""}; bir yakını ya da şirket hattı olabilir, görüşmede sorulmalı`,
    };
  return { result: "not_available", score: null, text: `${person.fullName}: operatör ad karşılaştırması yapamadı` };
}
