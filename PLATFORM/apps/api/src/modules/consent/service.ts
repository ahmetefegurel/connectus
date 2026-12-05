/**
 * KVKK onayları: kayıt, güncel durum ve kontrol. Kayıtlar yalnızca eklenir; güncel durum en son satırdır.
 */
import { CONSENT_KINDS, LEGAL_VERSION, type ConsentKind } from "@tedarikhub/shared";
import { and, desc, eq, inArray } from "drizzle-orm";
import { consents } from "../../db/schema";
import type { DbOrTx } from "../../lib/core";

export type ConsentChannel = "kayit" | "ayarlar" | "ai_istemi" | "tohum";
export interface ConsentState {
  granted: boolean;
  version: string;
  channel: string;
  at: Date;
}

export async function recordConsent(
  db: DbOrTx,
  v: { userId: string; orgId: string; kind: ConsentKind; granted: boolean; channel: ConsentChannel; ip?: string | null; at?: Date },
) {
  await db.insert(consents).values({
    userId: v.userId,
    orgId: v.orgId,
    kind: v.kind,
    granted: v.granted,
    version: LEGAL_VERSION,
    channel: v.channel,
    ip: v.ip ?? null,
    ...(v.at ? { createdAt: v.at } : {}),
  });
}

/** Kullanıcının her tür için güncel durumu (hiç kaydı olmayan tür null) */
export async function currentConsents(db: DbOrTx, userId: string): Promise<Record<ConsentKind, ConsentState | null>> {
  const rows = await db.select().from(consents).where(eq(consents.userId, userId)).orderBy(desc(consents.createdAt));
  const out = Object.fromEntries(CONSENT_KINDS.map((k) => [k, null])) as Record<ConsentKind, ConsentState | null>;
  for (const r of rows) {
    const k = r.kind as ConsentKind;
    if (k in out && !out[k]) out[k] = { granted: r.granted, version: r.version, channel: r.channel, at: r.createdAt };
  }
  return out;
}

export async function consentHistory(db: DbOrTx, userId: string, limit = 30) {
  return db
    .select({ kind: consents.kind, granted: consents.granted, version: consents.version, channel: consents.channel, at: consents.createdAt })
    .from(consents)
    .where(eq(consents.userId, userId))
    .orderBy(desc(consents.createdAt))
    .limit(limit);
}

export async function hasConsent(db: DbOrTx, userId: string, kind: ConsentKind) {
  const [r] = await db
    .select({ granted: consents.granted })
    .from(consents)
    .where(and(eq(consents.userId, userId), eq(consents.kind, kind)))
    .orderBy(desc(consents.createdAt))
    .limit(1);
  return r?.granted === true;
}

/** Firmalardan hangilerinde en az bir kullanıcının bu türde güncel onayı var */
export async function orgsWithConsent(db: DbOrTx, kind: ConsentKind, orgIds?: string[]): Promise<Set<string>> {
  if (orgIds && orgIds.length === 0) return new Set();
  const rows = await db
    .select({ userId: consents.userId, orgId: consents.orgId, granted: consents.granted, at: consents.createdAt })
    .from(consents)
    .where(and(eq(consents.kind, kind), orgIds ? inArray(consents.orgId, orgIds) : undefined))
    .orderBy(desc(consents.createdAt));
  const seen = new Set<string>();
  const ok = new Set<string>();
  for (const r of rows) {
    if (seen.has(r.userId)) continue; // kullanıcının en son kaydı belirleyici
    seen.add(r.userId);
    if (r.granted) ok.add(r.orgId);
  }
  return ok;
}
