/**
 * Kullanıcı bildirimleri (BiP ya da profildeki kanal). Bildirim yan iştir: gönderilemezse sipariş ya da ödeme akışı
 * durmaz, sonuç denetim kaydına yazılır. Her bildirim firmanın telefonu kayıtlı ilk kullanıcısına (önce firma sahibi)
 * gider; tam numara kayda yazılmaz, maskelenir.
 */
import { and, desc, eq, inArray } from "drizzle-orm";
import type { AppContext } from "../../app";
import { auditLog, organizations, users } from "../../db/schema";
import { audit } from "../../lib/core";
import { maskPhone, toE164 } from "../operator/signals";

export const NOTIFY_ACTIONS = ["NOTIFY_SENT", "NOTIFY_SKIPPED", "NOTIFY_FAILED"] as const;

export interface Notice {
  /** Bildirim türü, ör. "odeme_alindi", "vade_7_gun_once" */
  kind: string;
  text: string;
  /** Bildirimin ilgili olduğu kayıt (denetim günlüğünde) */
  entity: string;
  entityId: string;
}

export async function notifyOrg(ctx: AppContext, orgId: string, n: Notice): Promise<void> {
  const ch = ctx.integrations.notifier;
  const base = { orgId, channel: ch.name, channelLabel: ch.label ?? ch.name, kind: n.kind, text: n.text };
  try {
    const people = await ctx.db.select({ phone: users.phone, role: users.role }).from(users).where(eq(users.orgId, orgId));
    const target = people
      .map((p) => ({ ...p, e164: toE164(p.phone) }))
      .filter((p): p is typeof p & { e164: string } => !!p.e164)
      .sort((a, b) => Number(b.role === "OWNER") - Number(a.role === "OWNER"))[0];
    if (!target) {
      await audit(ctx.db, null, "NOTIFY_SKIPPED", n.entity, n.entityId, { ...base, reason: "Firmada kayıtlı cep telefonu yok" });
      return;
    }
    const r = await ch.send({ toPhone: target.e164, kind: n.kind, text: n.text, ref: n.entityId });
    await audit(ctx.db, null, r.delivered ? "NOTIFY_SENT" : "NOTIFY_FAILED", n.entity, n.entityId, {
      ...base,
      to: maskPhone(target.e164),
      messageId: r.id,
    });
  } catch (e) {
    // Bildirim hatası asıl işi bozmaz; kayıt da yazılamazsa yalnızca günlüğe düşer
    await audit(ctx.db, null, "NOTIFY_FAILED", n.entity, n.entityId, { ...base, reason: e instanceof Error ? e.message : "Bilinmeyen hata" }).catch(() => {});
  }
}

/** Operasyon: son bildirimler (gönderilen, atlanan, başarısız) */
export async function recentNotifications(ctx: AppContext, limit = 100) {
  const rows = await ctx.db
    .select()
    .from(auditLog)
    .where(inArray(auditLog.action, [...NOTIFY_ACTIONS]))
    .orderBy(desc(auditLog.createdAt))
    .limit(limit);
  const orgIds = [...new Set(rows.map((r) => r.data.orgId).filter((x): x is string => typeof x === "string"))];
  const orgs = orgIds.length
    ? await ctx.db.select({ id: organizations.id, name: organizations.legalName, type: organizations.type }).from(organizations).where(inArray(organizations.id, orgIds))
    : [];
  const byId = new Map(orgs.map((o) => [o.id, o]));
  const items = rows.map((r) => {
    const d = r.data as Record<string, string | undefined>;
    const org = d.orgId ? byId.get(d.orgId) : undefined;
    return {
      id: r.id,
      at: r.createdAt,
      status: r.action === "NOTIFY_SENT" ? ("gonderildi" as const) : r.action === "NOTIFY_SKIPPED" ? ("atlandi" as const) : ("hata" as const),
      channel: d.channelLabel ?? d.channel ?? "",
      kind: d.kind ?? "",
      text: d.text ?? "",
      to: d.to ?? null,
      reason: d.reason ?? null,
      org: org ? { id: org.id, name: org.name, type: org.type } : null,
      entity: r.entity,
      entityId: r.entityId,
    };
  });
  return {
    items,
    summary: {
      sent: items.filter((i) => i.status === "gonderildi").length,
      skipped: items.filter((i) => i.status === "atlandi").length,
      failed: items.filter((i) => i.status === "hata").length,
    },
  };
}

/** Bir kayda giden bildirimler (testler ve ayrıntı ekranları için) */
export async function notificationsFor(ctx: AppContext, entity: string, entityId: string) {
  return ctx.db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.entity, entity), eq(auditLog.entityId, entityId), inArray(auditLog.action, [...NOTIFY_ACTIONS])))
    .orderBy(desc(auditLog.createdAt));
}
