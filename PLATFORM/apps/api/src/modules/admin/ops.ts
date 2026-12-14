/**
 * Operasyon paneli verisi: menüdeki bekleyen iş sayıları, satıcı doğrulama dosyası, zenginleştirilmiş ihtilaf,
 * kaçak ve sipariş listeleri, son operasyon işlemleri. Hepsi yalnızca PLATFORM hesabına açık uçlardan döner.
 */
import { isValidTckn, isValidVkn } from "@tedarikhub/shared";
import { and, count, desc, eq, gte, inArray, sql } from "drizzle-orm";
import {
  auditLog,
  conversations,
  disputes,
  messages,
  orderItems,
  orders,
  organizations,
  orgAiDocuments,
  orgDocuments,
  products,
  shipments,
  users,
  vadePlans,
} from "../../db/schema";
import type { DbOrTx } from "../../lib/core";
import type { OperatorSignals } from "../../integrations";
import { withFraud } from "../docs/fraud";
import { checkHolder, checkLine } from "../operator/signals";
import { OPEN_STATUSES } from "./riskcenter";

const DAY = 86_400_000;
const nameMap = async (db: DbOrTx, ids: string[]) => {
  const uniq = [...new Set(ids)];
  if (!uniq.length) return new Map<string, { name: string; type: string; city: string }>();
  const rows = await db.select({ id: organizations.id, name: organizations.legalName, type: organizations.type, city: organizations.city }).from(organizations).where(inArray(organizations.id, uniq));
  return new Map(rows.map((r) => [r.id, { name: r.name, type: r.type, city: r.city }]));
};

/** Menüdeki rozetler: her biri ekibin bekleyen bir işi */
export async function opsSummary(db: DbOrTx, now: Date, op?: OperatorSignals) {
  const [pending] = await db.select({ n: count() }).from(organizations).where(and(eq(organizations.type, "SELLER"), eq(organizations.verificationStatus, "PENDING")));
  const [openDisputes] = await db.select({ n: count() }).from(disputes).where(eq(disputes.status, "OPEN"));
  const [openOrders] = await db.select({ n: count() }).from(orders).where(inArray(orders.status, [...OPEN_STATUSES]));
  const [leak] = await db
    .select({ n: count() })
    .from(messages)
    .where(and(sql`jsonb_array_length(${messages.leakageFindings}) > 0`, gte(messages.createdAt, new Date(now.getTime() - 7 * DAY))));
  const docs = await withFraud(db, await db.select().from(orgAiDocuments));
  // SIM'i son 72 saatte değişen hatlar (hesap ele geçirme belirtisi; IBAN ve vade bu sürede kapalı)
  const phones = op ? await db.select({ phone: users.phone }).from(users).where(sql`${users.phone} is not null`) : [];
  const lines = op ? await Promise.all(phones.map((p) => checkLine(op, p.phone, now))) : [];
  // Vadesi geçmiş ya da tahsilata devredilmiş vadeli alımlar
  const [vadeLate] = await db.select({ n: count() }).from(vadePlans).where(inArray(vadePlans.status, ["OVERDUE", "COLLECTION"]));
  return {
    pendingSellers: pending!.n,
    openDisputes: openDisputes!.n,
    openOrders: openOrders!.n,
    leakage7d: leak!.n,
    highFraudDocs: docs.filter((d) => d.fraud.level === "yuksek").length,
    flaggedDocs: docs.filter((d) => d.fraud.level !== "temiz").length,
    lineHolds: lines.filter((l) => l.level === "yuksek").length,
    vadeLate: vadeLate!.n,
  };
}

const IBAN_RX = /^TR\d{24}$/;
/** ISO 13616 mod-97 kontrolü */
export function ibanValid(raw: string | null): boolean {
  if (!raw) return false;
  const iban = raw.replace(/\s+/g, "").toUpperCase();
  if (!IBAN_RX.test(iban)) return false;
  const moved = iban.slice(4) + iban.slice(0, 4);
  const digits = moved.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rem = 0;
  for (const ch of digits) rem = (rem * 10 + Number(ch)) % 97;
  return rem === 1;
}

export type CheckStatus = "gecti" | "uyari" | "kaldi";
export interface VerifyCheck {
  key: string;
  label: string;
  status: CheckStatus;
  detail: string;
}

/** Satıcı doğrulama dosyası: firma bilgisi, kullanıcılar, belgeler (sahtecilik sonucuyla), ürünler ve kontrol listesi */
export async function sellerDossier(db: DbOrTx, id: string, op?: OperatorSignals, now = new Date()) {
  const [org] = await db.select().from(organizations).where(eq(organizations.id, id));
  if (!org || org.type !== "SELLER") return null;
  const people = await db.select({ id: users.id, fullName: users.fullName, email: users.email, phone: users.phone, role: users.role }).from(users).where(eq(users.orgId, id));
  const files = await db.select().from(orgDocuments).where(eq(orgDocuments.orgId, id));
  const ai = await withFraud(db, await db.select().from(orgAiDocuments).where(eq(orgAiDocuments.orgId, id)).orderBy(desc(orgAiDocuments.createdAt)));
  const prod = await db.select({ status: products.status, n: count() }).from(products).where(eq(products.sellerOrgId, id)).groupBy(products.status);
  const activeProducts = prod.find((p) => p.status === "ACTIVE")?.n ?? 0;
  const allProducts = prod.reduce((t, p) => t + p.n, 0);

  const taxOk = org.taxIdType === "VKN" ? isValidVkn(org.taxId) : isValidTckn(org.taxId);
  const verifiedDocs = ai.filter((d) => d.consistency.verdict === "tutarli" && d.fraud.level !== "yuksek");
  const highFraud = ai.filter((d) => d.fraud.level === "yuksek");
  const review = ai.filter((d) => d.fraud.level === "supheli" || (d.consistency.verdict !== "tutarli" && d.consistency.verdict !== "tutarsiz"));
  const contradict = ai.filter((d) => d.consistency.verdict === "tutarsiz");
  const checks: VerifyCheck[] = [
    { key: "vergi", label: "Vergi kimlik numarası", status: taxOk ? "gecti" : "kaldi", detail: taxOk ? `${org.taxIdType} ${org.taxId} doğrulama hanesi tutuyor, ${org.taxOffice} VD` : `${org.taxIdType} ${org.taxId} geçerli bir numara değil` },
    {
      key: "iban",
      label: "IBAN",
      status: !org.iban ? "kaldi" : ibanValid(org.iban) ? "gecti" : "kaldi",
      detail: !org.iban ? "IBAN girilmemiş; onaylanırsa ödeme alt hesabı açılamaz" : ibanValid(org.iban) ? "TR IBAN, kontrol hanesi tutuyor. Hesap sahibinin firma unvanıyla aynı olduğu PSP'de ayrıca kontrol edilir." : "IBAN biçimi ya da kontrol hanesi hatalı",
    },
    {
      key: "adres",
      label: "Adres",
      status: org.address && org.district ? "gecti" : "uyari",
      detail: org.address && org.district ? `${org.address}, ${org.district} / ${org.city}` : `Yalnızca il var (${org.city}); saha ziyareti ya da görüntülü görüşme için açık adres istenmeli`,
    },
    {
      key: "belge",
      label: "Doğrulanmış belge",
      // Belge eksikliği onayı engellemez: doğrulama görüşmesinde asılları istenir
      status: verifiedDocs.length ? "gecti" : "uyari",
      detail: verifiedDocs.length
        ? `${verifiedDocs.map((d) => d.docType).join(", ")} profille tutarlı`
        : ai.length || files.length
          ? "Yüklenen belgelerin hiçbiri henüz profille tutarlı bulunmadı; görüşmede asılları istenmeli"
          : "Hiç belge yüklenmemiş; doğrulama görüşmesinde vergi levhası ve imza sirküleri istenmeli",
    },
    {
      key: "sahtecilik",
      label: "Belge sahteciliği",
      status: highFraud.length ? "kaldi" : review.length || contradict.length ? "uyari" : "gecti",
      detail: highFraud.length
        ? `${highFraud.map((d) => d.docType).join(", ")}: ${highFraud[0]!.fraud.summary}`
        : review.length || contradict.length
          ? `${review.length + contradict.length} belge incelenmeli`
          : "Şüpheli belge yok",
    },
    { key: "katalog", label: "Katalog", status: activeProducts > 0 ? "gecti" : "uyari", detail: activeProducts > 0 ? `${activeProducts} yayında ürün${allProducts > activeProducts ? `, ${allProducts - activeProducts} taslak/pasif` : ""}` : "Yayında ürün yok; onaydan sonra satış başlayamaz" },
    {
      key: "kisi",
      label: "Yetkili kişi",
      status: people.some((p) => p.phone) ? "gecti" : "uyari",
      detail: people.length ? people.map((p) => `${p.fullName}${p.phone ? "" : " (telefon yok)"}`).join(", ") : "Kullanıcı yok",
    },
  ];
  // Operatör sinyali: yetkilinin adı hat sahibiyle eşleşiyor mu, hatta yakın zamanda SIM değişikliği var mı
  const operator = op
    ? await Promise.all(
        people.map(async (p) => ({ userId: p.id, fullName: p.fullName, holder: await checkHolder(op, p), line: await checkLine(op, p.phone, now) })),
      )
    : [];
  if (op) {
    const withPhone = operator.filter((o) => o.holder.result !== "telefon_yok");
    const swapped = operator.filter((o) => o.line.level === "yuksek" || o.line.level === "dikkat");
    const mismatch = operator.filter((o) => o.holder.result === "false");
    const matched = operator.filter((o) => o.holder.result === "true");
    const problems = [...swapped.map((o) => `${o.fullName}: ${o.line.text}`), ...mismatch.map((o) => o.holder.text)];
    const detail = !withPhone.length
      ? "Yetkililerin hiçbirinin cep telefonu yok; operatörden doğrulanamadı, görüşmede telefon istenmeli"
      : problems.length
        ? problems.join(". ")
        : withPhone.map((o) => o.holder.text).join(". ");
    checks.push({
      key: "hat",
      label: "Operatör hat kontrolü",
      // Hat sinyali tek başına reddettirmez: yakını ya da şirket adına hat çok yaygın, görüşmede sorulur
      status: withPhone.length && !swapped.some((o) => o.line.level === "yuksek") && !mismatch.length && matched.length ? "gecti" : "uyari",
      detail,
    });
  }
  if (org.sellerKind === "MANUFACTURER") {
    const capacity = verifiedDocs.some((d) => /KAPASITE/i.test(d.docType));
    checks.push({
      key: "uretici",
      label: "Üretici beyanı",
      status: capacity ? "gecti" : "uyari",
      detail: capacity ? "Kapasite raporu doğrulanmış; üretici rozeti verilebilir" : "Kapasite raporu yok; üretici rozeti saha ziyaretinde üretim görülmeden verilmemeli",
    });
  }
  const blockers = checks.filter((c) => c.status === "kaldi" && c.key !== "belge");
  return {
    org: {
      id: org.id,
      legalName: org.legalName,
      taxIdType: org.taxIdType,
      taxId: org.taxId,
      taxOffice: org.taxOffice,
      mersisNo: org.mersisNo,
      city: org.city,
      district: org.district,
      address: org.address,
      sellerKind: org.sellerKind,
      manufacturerBadge: org.manufacturerBadge,
      iban: org.iban,
      verificationStatus: org.verificationStatus,
      verificationMethod: org.verificationMethod,
      rejectionReason: org.rejectionReason,
      verifiedAt: org.verifiedAt,
      createdAt: org.createdAt,
      profile: org.profile,
      membershipTier: org.membershipTier,
    },
    people: people.map((p) => {
      const o = operator.find((x) => x.userId === p.id);
      return { ...p, line: o ? { level: o.line.level, text: o.line.text } : null, holder: o ? { result: o.holder.result, text: o.holder.text } : null };
    }),
    files: files.map((f) => ({ id: f.id, kind: f.kind, url: f.url, createdAt: f.createdAt })),
    documents: ai.map((d) => ({
      id: d.id,
      docType: d.docType,
      fileName: d.fileName,
      documentNo: (d.extract.documentNo as string | null) ?? null,
      issuer: (d.extract.issuer as string | null) ?? null,
      validUntil: (d.extract.validUntil as string | null) ?? null,
      verdict: d.consistency.verdict,
      fraud: { level: d.fraud.level, summary: d.fraud.summary },
      source: d.source,
      createdAt: d.createdAt,
    })),
    products: { active: activeProducts, total: allProducts },
    checks,
    /** İstanbul pilotunda saha ziyareti, diğer illerde görüntülü görüşme (Karar 15) */
    suggestedMethod: org.city === "İstanbul" ? "FIELD_VISIT" : "VIDEO_CALL",
    canApprove: blockers.length === 0,
    blockers: blockers.map((b) => b.label),
  };
}

/** Satıcı listesi, her satırda dosyanın kısa durumu */
export async function sellerList(db: DbOrTx, status?: "PENDING" | "VERIFIED" | "REJECTED") {
  const rows = await db
    .select()
    .from(organizations)
    .where(status ? and(eq(organizations.type, "SELLER"), eq(organizations.verificationStatus, status)) : eq(organizations.type, "SELLER"))
    .orderBy(desc(organizations.createdAt));
  const ids = rows.map((r) => r.id);
  const ai = ids.length ? await withFraud(db, await db.select().from(orgAiDocuments).where(inArray(orgAiDocuments.orgId, ids))) : [];
  const prod = ids.length
    ? await db.select({ orgId: products.sellerOrgId, n: count() }).from(products).where(and(inArray(products.sellerOrgId, ids), eq(products.status, "ACTIVE"))).groupBy(products.sellerOrgId)
    : [];
  const pn = new Map(prod.map((p) => [p.orgId, p.n]));
  return rows.map((o) => {
    const docs = ai.filter((d) => d.orgId === o.id);
    return {
      id: o.id,
      legalName: o.legalName,
      taxIdType: o.taxIdType,
      taxId: o.taxId,
      city: o.city,
      district: o.district,
      sellerKind: o.sellerKind,
      manufacturerBadge: o.manufacturerBadge,
      verificationStatus: o.verificationStatus,
      verificationMethod: o.verificationMethod,
      createdAt: o.createdAt,
      ibanOk: ibanValid(o.iban),
      docs: docs.length,
      verifiedDocs: docs.filter((d) => d.consistency.verdict === "tutarli" && d.fraud.level !== "yuksek").length,
      fraudHigh: docs.filter((d) => d.fraud.level === "yuksek").length,
      activeProducts: pn.get(o.id) ?? 0,
      waitingDays: o.verificationStatus === "PENDING" ? Math.floor((Date.now() - o.createdAt.getTime()) / DAY) : null,
    };
  });
}

/** Açık itirazlar: sipariş, taraflar, kalemler, kargo ve karar önizlemesi için tutarlar */
export async function disputeList(db: DbOrTx) {
  const rows = await db
    .select({ dispute: disputes, order: orders, openedBy: users.fullName })
    .from(disputes)
    .innerJoin(orders, eq(disputes.orderId, orders.id))
    .leftJoin(users, eq(users.id, disputes.openedByUserId))
    .where(eq(disputes.status, "OPEN"))
    .orderBy(disputes.createdAt);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.order.id);
  const names = await nameMap(db, rows.flatMap((r) => [r.order.buyerOrgId, r.order.sellerOrgId]));
  const items = await db.select({ orderId: orderItems.orderId, title: orderItems.titleSnapshot, color: orderItems.color, packs: orderItems.packs, pieces: orderItems.pieces, gross: orderItems.gross }).from(orderItems).where(inArray(orderItems.orderId, ids));
  const ships = await db.select().from(shipments).where(inArray(shipments.orderId, ids));
  return rows.map((r) => {
    const s = ships.find((x) => x.orderId === r.order.id);
    return {
      dispute: {
        id: r.dispute.id,
        reason: r.dispute.reason,
        description: r.dispute.description,
        unboxingVideoUrl: r.dispute.unboxingVideoUrl,
        claimedGross: r.dispute.claimedGross,
        createdAt: r.dispute.createdAt,
        openedBy: r.openedBy,
      },
      order: {
        id: r.order.id,
        orderNo: r.order.orderNo,
        status: r.order.status,
        gross: r.order.gross,
        method: r.order.method,
        createdAt: r.order.createdAt,
        deliveredAt: r.order.deliveredAt,
      },
      buyer: names.get(r.order.buyerOrgId)?.name ?? "",
      seller: names.get(r.order.sellerOrgId)?.name ?? "",
      items: items.filter((i) => i.orderId === r.order.id),
      shipment: s ? { carrierCode: s.carrierCode, trackingNumber: s.trackingNumber, shippedAt: s.shippedAt, deliveredAt: s.deliveredAt, deliveryEvidence: s.deliveryEvidence } : null,
    };
  });
}

/** Kaçak uyarıları: konuşma bazında, taraflar ve gönderen firmayla */
export async function leakageList(db: DbOrTx) {
  const rows = await db
    .select({ msg: messages, buyerOrgId: conversations.buyerOrgId, sellerOrgId: conversations.sellerOrgId })
    .from(messages)
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .where(sql`jsonb_array_length(${messages.leakageFindings}) > 0`)
    .orderBy(desc(messages.createdAt))
    .limit(500);
  const names = await nameMap(db, rows.flatMap((r) => [r.buyerOrgId, r.sellerOrgId]));
  const byConv = new Map<string, { conversationId: string; buyer: string; seller: string; lastAt: Date; messages: unknown[]; senders: Set<string> }>();
  for (const r of rows) {
    const g = byConv.get(r.msg.conversationId) ?? { conversationId: r.msg.conversationId, buyer: names.get(r.buyerOrgId)?.name ?? "", seller: names.get(r.sellerOrgId)?.name ?? "", lastAt: r.msg.createdAt, messages: [], senders: new Set<string>() };
    g.messages.push({
      id: r.msg.id,
      body: r.msg.body,
      rawBody: r.msg.rawBody,
      findings: r.msg.leakageFindings,
      createdAt: r.msg.createdAt,
      from: r.msg.senderOrgId === r.sellerOrgId ? "satici" : "alici",
    });
    g.senders.add(r.msg.senderOrgId === r.sellerOrgId ? "satici" : "alici");
    byConv.set(r.msg.conversationId, g);
  }
  return [...byConv.values()].map(({ senders, ...g }) => ({ ...g, senders: [...senders], count: g.messages.length }));
}

/** Operasyonun sipariş listesi: durum filtresiyle, taraflar ve kargo */
export async function orderList(db: DbOrTx, status?: string) {
  const rows = await db
    .select()
    .from(orders)
    .where(status ? eq(orders.status, status as (typeof orders.status.enumValues)[number]) : undefined)
    .orderBy(desc(orders.createdAt))
    .limit(200);
  const names = await nameMap(db, rows.flatMap((r) => [r.buyerOrgId, r.sellerOrgId]));
  const ids = rows.map((r) => r.id);
  const ships = ids.length ? await db.select({ orderId: shipments.orderId, carrierCode: shipments.carrierCode, trackingNumber: shipments.trackingNumber }).from(shipments).where(inArray(shipments.orderId, ids)) : [];
  const items = ids.length ? await db.select({ orderId: orderItems.orderId, title: orderItems.titleSnapshot, gross: orderItems.gross }).from(orderItems).where(inArray(orderItems.orderId, ids)) : [];
  const counts = await db.select({ status: orders.status, n: count() }).from(orders).groupBy(orders.status);
  return {
    counts: Object.fromEntries(counts.map((c) => [c.status, c.n])),
    orders: rows.map((o) => {
      const its = items.filter((i) => i.orderId === o.id).sort((a, b) => b.gross - a.gross);
      const s = ships.find((x) => x.orderId === o.id);
      return {
        id: o.id,
        orderNo: o.orderNo,
        status: o.status,
        method: o.method,
        gross: o.gross,
        buyer: names.get(o.buyerOrgId)?.name ?? "",
        seller: names.get(o.sellerOrgId)?.name ?? "",
        mainItem: its[0]?.title ?? "",
        moreItems: Math.max(0, its.length - 1),
        createdAt: o.createdAt,
        autoAcceptAt: o.autoAcceptAt,
        shipment: s ?? null,
      };
    }),
  };
}

const ACTION_LABEL: Record<string, string> = {
  VERIFY_SELLER: "Satıcı doğrulandı",
  REJECT_SELLER: "Satıcı başvurusu reddedildi",
  RESOLVE_DISPUTE: "İtiraz karara bağlandı",
  OPERATOR_HOLD: "SIM değişikliği nedeniyle IBAN değişikliği durduruldu",
};

/** Son operasyon işlemleri (denetim kaydından), kim yaptı */
export async function recentOps(db: DbOrTx, limit = 8) {
  const rows = await db
    .select({ a: auditLog, who: users.fullName })
    .from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.actorUserId))
    .where(inArray(auditLog.action, Object.keys(ACTION_LABEL)))
    .orderBy(desc(auditLog.createdAt))
    .limit(limit);
  const orgIds = rows.filter((r) => r.a.entity === "organization").map((r) => r.a.entityId);
  const orderIds = rows.filter((r) => r.a.entity === "order").map((r) => r.a.entityId);
  const names = await nameMap(db, orgIds);
  const nos = orderIds.length ? await db.select({ id: orders.id, orderNo: orders.orderNo }).from(orders).where(inArray(orders.id, orderIds)) : [];
  return rows.map((r) => ({
    id: r.a.id,
    action: r.a.action,
    label: ACTION_LABEL[r.a.action] ?? r.a.action,
    subject: r.a.entity === "organization" ? (names.get(r.a.entityId)?.name ?? "") : (nos.find((n) => n.id === r.a.entityId)?.orderNo ?? ""),
    who: r.who,
    at: r.a.createdAt,
    note: (r.a.data.reason as string | undefined) ?? (r.a.data.note as string | undefined) ?? null,
  }));
}
