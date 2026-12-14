/**
 * Operasyon paneli › Operatör sinyalleri: telefonu olan tüm kullanıcıların hat durumu, satıcılarda hat sahibi eşleşmesi
 * ve sinyal yüzünden durdurulan işlemler.
 */
import { desc, eq, inArray } from "drizzle-orm";
import { auditLog, organizations, users } from "../../db/schema";
import type { OperatorSignals } from "../../integrations";
import type { DbOrTx } from "../../lib/core";
import { checkHolder, checkLine, LINE_POLICY, type LineLevel } from "./signals";

const RANK: Record<LineLevel, number> = { yuksek: 0, dikkat: 1, bilinmiyor: 2, temiz: 3 };

export async function operatorOverview(db: DbOrTx, op: OperatorSignals, now: Date) {
  const people = await db
    .select({
      userId: users.id,
      fullName: users.fullName,
      phone: users.phone,
      orgId: organizations.id,
      org: organizations.legalName,
      orgType: organizations.type,
      orgStatus: organizations.verificationStatus,
    })
    .from(users)
    .innerJoin(organizations, eq(organizations.id, users.orgId));
  const rows = await Promise.all(
    people
      .filter((p) => p.phone && p.orgType !== "PLATFORM")
      .map(async (p) => ({
        userId: p.userId,
        fullName: p.fullName,
        orgId: p.orgId,
        org: p.org,
        orgType: p.orgType,
        orgStatus: p.orgStatus,
        line: await checkLine(op, p.phone, now),
        // Hat sahibi eşleşmesi satıcı doğrulamasında kullanılır
        holder: p.orgType === "SELLER" ? await checkHolder(op, p) : null,
      })),
  );
  rows.sort((a, b) => RANK[a.line.level] - RANK[b.line.level] || Number(b.holder?.result === "false") - Number(a.holder?.result === "false") || a.org.localeCompare(b.org, "tr"));

  const holdRows = await db.select().from(auditLog).where(eq(auditLog.action, "OPERATOR_HOLD")).orderBy(desc(auditLog.createdAt)).limit(20);
  const orgIds = [...new Set(holdRows.map((h) => h.entityId))];
  const names = orgIds.length ? await db.select({ id: organizations.id, name: organizations.legalName }).from(organizations).where(inArray(organizations.id, orgIds)) : [];
  const actors = holdRows.length
    ? await db.select({ id: users.id, fullName: users.fullName }).from(users).where(inArray(users.id, holdRows.map((h) => h.actorUserId).filter((x): x is string => !!x)))
    : [];

  return {
    operator: op.name,
    policy: LINE_POLICY,
    withoutPhone: people.filter((p) => !p.phone && p.orgType !== "PLATFORM").length,
    summary: {
      lines: rows.length,
      yuksek: rows.filter((r) => r.line.level === "yuksek" && r.line.cause !== "yonlendirme").length,
      forwarding: rows.filter((r) => r.line.forwarding === true).length,
      dikkat: rows.filter((r) => r.line.level === "dikkat").length,
      holderMismatch: rows.filter((r) => r.holder?.result === "false").length,
    },
    rows,
    holds: holdRows.map((h) => ({
      id: h.id,
      at: h.createdAt,
      org: names.find((n) => n.id === h.entityId)?.name ?? "",
      person: actors.find((a) => a.id === h.actorUserId)?.fullName ?? null,
      action: h.data.action === "IBAN_CHANGE" ? "IBAN değişikliği" : String(h.data.action ?? ""),
      hoursSinceSwap: (h.data.hoursSinceSwap as number | null | undefined) ?? null,
      cause: h.data.cause === "yonlendirme" ? ("yonlendirme" as const) : ("sim" as const),
    })),
  };
}
