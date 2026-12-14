/**
 * Vadeli alım planları: siparişte kurulur, finansman ortağı vadeli kısmı öder, alıcı vade sonunda ortağa öder.
 *
 *  PENDING ──(alıcının peşin kısmı ödendi / peşin kısım yok)──▶ ACTIVE ──(vade günü geçti)──▶ OVERDUE ──(30 gün)──▶ COLLECTION
 *     │                                                         │  ▲                          │
 *     └─(ödeme yapılmadı)─▶ CANCELLED                           ▼  └──────────────────────────┴──(ödendi)──▶ PAID
 *                                         iade/iptal anaparayı sıfırlarsa ──▶ CLOSED
 *
 * Para platformdan geçmez: ortak emanete yatırır, geri ödeme ortağın IBAN'ına gelir, ortağın bildirimi planı kapatır.
 */
import { and, eq, inArray } from "drizzle-orm";
import type { AppContext } from "../../app";
import { orders, organizations, vadePlans } from "../../db/schema";
import { audit, badRequest, conflict, forbidden, notFound, type DbOrTx } from "../../lib/core";
import { notifyOrg } from "../notify/service";
import { OPEN_PLAN, principalLeft } from "./offer";
import { VADE_POLICY, type VadePolicy } from "./policy";

const DAY = 86_400_000;
type Plan = typeof vadePlans.$inferSelect;

export const PLAN_STATUS_LABEL: Record<string, string> = {
  PENDING: "Peşin kısmın ödemesi bekleniyor",
  ACTIVE: "Vadesi gelmedi",
  OVERDUE: "Vadesi geçti",
  COLLECTION: "Tahsilata devredildi",
  PAID: "Ödendi",
  CLOSED: "İade ile kapandı",
  CANCELLED: "İptal edildi",
};

const tl = (kurus: number) => `${(kurus / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;
const dateTr = (d: Date) => d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Istanbul" });

/** Vade gününe kalan gün (eksi: gecikme). Gün, vade anından itibaren tam 24 saatlik dilimlerle sayılır */
export function daysToDue(due: Date, now: Date) {
  const diff = due.getTime() - now.getTime();
  return diff >= 0 ? Math.ceil(diff / DAY) : -Math.floor(-diff / DAY);
}

/**
 * Bugün kapatılırsa ödenecek tutar. Erken ödemede vade farkı geçen gün kadar alınır (en az minFeeDays),
 * vadesinde tam fark, gecikmede ayrıca kalan anaparaya günlük gecikme faizi.
 */
export function payoff(plan: Pick<Plan, "financed" | "fee" | "principalReduced" | "termDays" | "startAt" | "dueDate">, now: Date, p: VadePolicy = VADE_POLICY) {
  const principal = principalLeft(plan);
  const feeFull = plan.financed > 0 ? Math.round((plan.fee * principal) / plan.financed) : 0;
  const start = plan.startAt ?? now;
  const due = plan.dueDate ?? new Date(start.getTime() + plan.termDays * DAY);
  const elapsed = Math.max(0, Math.ceil((now.getTime() - start.getTime()) / DAY));
  const late = now > due ? Math.floor((now.getTime() - due.getTime()) / DAY) : 0;
  const fee = now >= due ? feeFull : Math.min(feeFull, Math.round((feeFull * Math.max(elapsed, p.collection.minFeeDays)) / plan.termDays));
  const lateFee = Math.round(principal * p.collection.lateDailyRate * late);
  return { principal, fee, feeFull, saved: feeFull - fee, lateFee, daysLate: late, total: principal + fee + lateFee };
}

function reminderText(offset: number, plan: Plan, now: Date) {
  const due = plan.dueDate!;
  const amount = tl(payoff(plan, offset <= 0 ? due : now).total);
  if (offset < 0) return `Vadeli alım ödemenizin son günü ${dateTr(due)} (${-offset} gün sonra). Ödenecek tutar ${amount}; erken öderseniz vade farkı düşer.`;
  if (offset === 0) return `Vadeli alım ödemenizin son günü bugün. Ödenecek tutar ${amount}.`;
  const p = VADE_POLICY.collection;
  return `Vadeli alım ödemeniz ${offset} gün gecikti. Kalan anaparaya günlük %${(p.lateDailyRate * 100).toLocaleString("tr-TR")} gecikme faizi işliyor, ödenene kadar yeni vadeli alım kapalı. ${p.collectionAfterDays}. günde tahsilat finansman ortağına devredilir. Bugün ödenecek: ${amount}.`;
}

const reminderKind = (offset: number) => (offset < 0 ? `vade_${-offset}_gun_once` : offset === 0 ? "vade_gunu" : `gecikme_${offset}_gun`);

// ───────────────────────── Kurulum ─────────────────────────
/** Alıcının peşin kısmı ödendiğinde (ya da peşin kısım yoksa siparişte) ortak vadeli tutarı emanete yatırır */
export async function activatePlan(ctx: AppContext, tx: DbOrTx, checkoutId: string, now: Date) {
  const [plan] = await tx.select().from(vadePlans).where(eq(vadePlans.checkoutId, checkoutId));
  if (!plan || plan.status !== "PENDING") return null;
  const dueDate = new Date(now.getTime() + plan.termDays * DAY);
  const { ref } = await ctx.integrations.financing.fund({ planId: plan.id, checkoutId, buyerOrgId: plan.buyerOrgId, amount: plan.financed, dueDate });
  await tx.update(vadePlans).set({ status: "ACTIVE", startAt: now, dueDate, partnerRef: ref }).where(eq(vadePlans.id, plan.id));
  await audit(tx, null, "VADE_FUNDED", "vade_plan", plan.id, { financed: plan.financed, termDays: plan.termDays, ref });
  return { ...plan, status: "ACTIVE", startAt: now, dueDate, partnerRef: ref };
}

/**
 * İade/iptal önce o siparişin vadeli kısmından düşer: alıcı borçlanmadığı mal için ödeme yapmaz, vade farkı da orantılı azalır.
 * Dönen tutar ortağa giden kısımdır; kalanı alıcıya iade edilir.
 */
export async function applyRefundToVade(ctx: AppContext, tx: DbOrTx, orderId: string, checkoutId: string, amount: number) {
  const [plan] = await tx.select().from(vadePlans).where(eq(vadePlans.checkoutId, checkoutId));
  if (!plan || !(OPEN_PLAN as readonly string[]).includes(plan.status)) return 0;
  const a = plan.allocations[orderId];
  if (!a) return 0;
  const covered = Math.min(amount, a.financed - a.reduced);
  if (covered <= 0) return 0;
  const allocations = { ...plan.allocations, [orderId]: { ...a, reduced: a.reduced + covered } };
  const principalReduced = plan.principalReduced + covered;
  const closed = principalReduced >= plan.financed;
  await ctx.integrations.financing.reducePrincipal({ ref: plan.partnerRef ?? plan.id, amount: covered });
  await tx
    .update(vadePlans)
    .set({ allocations, principalReduced, ...(closed ? { status: "CLOSED", paidAt: ctx.clock.now() } : {}) })
    .where(eq(vadePlans.id, plan.id));
  await audit(tx, null, "VADE_PRINCIPAL_REDUCED", "vade_plan", plan.id, { orderId, covered, closed });
  return covered;
}

// ───────────────────────── Geri ödeme ─────────────────────────
async function loadPlan(db: DbOrTx, planId: string) {
  const [plan] = await db.select().from(vadePlans).where(eq(vadePlans.id, planId));
  if (!plan) throw notFound("Vadeli alım");
  return plan;
}

/** Alıcı "Şimdi öde": ortaktan bu plana özel IBAN alınır, tutar bugünkü kapama tutarıdır */
export async function startRepayment(ctx: AppContext, actor: { orgId: string }, planId: string) {
  const plan = await loadPlan(ctx.db, planId);
  if (plan.buyerOrgId !== actor.orgId) throw forbidden();
  if (!(OPEN_PLAN as readonly string[]).includes(plan.status)) throw badRequest("INVALID_STATE", "Bu vadeli alımın ödenecek tutarı yok");
  const now = ctx.clock.now();
  const p = payoff(plan, now);
  const r = await ctx.integrations.financing.initRepayment({ planId: plan.id, ref: plan.partnerRef ?? plan.id, amount: p.total });
  await ctx.db.update(vadePlans).set({ repaymentRef: r.repaymentRef, repaymentIban: r.virtualIban }).where(eq(vadePlans.id, plan.id));
  return { planId: plan.id, iban: r.virtualIban, amount: p.total, breakdown: p, validOn: now.toISOString().slice(0, 10) };
}

/** Ortağın "geri ödeme alındı" bildirimi (webhook). Idempotent; tutar bugünkü kapama tutarına eşit olmalı */
export async function handleRepayment(ctx: AppContext, planId: string, paidAmount: number) {
  return ctx.db.transaction(async (tx) => {
    const [plan] = await tx.select().from(vadePlans).where(eq(vadePlans.id, planId)).for("update");
    if (!plan) throw notFound("Vadeli alım");
    if (plan.status === "PAID") return { alreadyProcessed: true };
    if (!(OPEN_PLAN as readonly string[]).includes(plan.status)) throw badRequest("INVALID_STATE", "Bu vadeli alımın ödenecek tutarı yok");
    const now = ctx.clock.now();
    const p = payoff(plan, now);
    if (paidAmount !== p.total) {
      // Eksik/fazla ödeme otomatik kapatılmaz; operasyon ortakla mutabakat yapar
      await audit(tx, null, "VADE_AMOUNT_MISMATCH", "vade_plan", plan.id, { paidAmount, expected: p.total });
      throw conflict("AMOUNT_MISMATCH", "Ödenen tutar kapama tutarıyla eşleşmiyor");
    }
    const onTime = !!plan.dueDate && now <= plan.dueDate;
    await tx.update(vadePlans).set({ status: "PAID", paidAt: now, paidAmount, feePaid: p.fee, lateFeePaid: p.lateFee }).where(eq(vadePlans.id, plan.id));
    await audit(tx, null, "VADE_PAID", "vade_plan", plan.id, { paidAmount, onTime, daysLate: p.daysLate, saved: p.saved });
    return { alreadyProcessed: false, onTime, ...p };
  });
}

// ───────────────────────── Hatırlatma ve gecikme (günlük iş) ─────────────────────────
/**
 * Açık planlar için: vadesi geçeni OVERDUE, 30 gün geçeni COLLECTION yapar; takvimdeki son hatırlatmayı (gönderilmediyse) ekler.
 * Kaçırılan eski hatırlatmalar geriye dönük gönderilmez, yalnızca en güncel olanı.
 */
export async function runVadeCollections(ctx: AppContext, p: VadePolicy = VADE_POLICY) {
  const now = ctx.clock.now();
  const open = await ctx.db.select().from(vadePlans).where(inArray(vadePlans.status, [...OPEN_PLAN]));
  const out = { checked: open.length, overdue: 0, collection: 0, reminders: 0 };
  for (const plan of open) {
    if (!plan.dueDate) continue;
    const toDue = daysToDue(plan.dueDate, now);
    const late = now > plan.dueDate ? Math.floor((now.getTime() - plan.dueDate.getTime()) / DAY) : 0;
    let status = plan.status;
    if (status === "ACTIVE" && now > plan.dueDate) {
      status = "OVERDUE";
      out.overdue++;
      await audit(ctx.db, null, "VADE_OVERDUE", "vade_plan", plan.id, {});
    }
    if (status === "OVERDUE" && late >= p.collection.collectionAfterDays) {
      status = "COLLECTION";
      out.collection++;
      await audit(ctx.db, null, "VADE_COLLECTION", "vade_plan", plan.id, { daysLate: late });
    }
    const reminders = [...plan.reminders];
    if (status !== "COLLECTION") {
      // Bugün itibarıyla zamanı gelmiş en son hatırlatma
      const elapsedOffset = now > plan.dueDate ? late : -toDue;
      const due = p.collection.reminders.filter((o) => o <= elapsedOffset && plan.startAt && plan.dueDate!.getTime() + o * DAY >= plan.startAt.getTime());
      const offset = due.length ? Math.max(...due) : null;
      if (offset !== null && !reminders.some((r) => r.kind === reminderKind(offset))) {
        reminders.push({ kind: reminderKind(offset), at: now.toISOString(), text: reminderText(offset, plan, now) });
        out.reminders++;
      }
    } else if (!reminders.some((r) => r.kind === "tahsilat")) {
      reminders.push({ kind: "tahsilat", at: now.toISOString(), text: `Ödeme ${late} gün gecikti; tahsilat finansman ortağına devredildi. Ortak sizinle doğrudan iletişime geçecek. Bu süreçte vadeli alım kapalı.` });
      out.reminders++;
    }
    if (status !== plan.status || reminders.length !== plan.reminders.length) {
      await ctx.db.update(vadePlans).set({ status, reminders }).where(eq(vadePlans.id, plan.id));
    }
    // Yeni eklenen hatırlatma alıcının telefonuna da gider (BiP); gönderilemezse kayıt yine planda durur
    for (const r of reminders.slice(plan.reminders.length)) {
      await notifyOrg(ctx, plan.buyerOrgId, { kind: r.kind, text: `Al Götür: ${r.text}`, entity: "vade_plan", entityId: plan.id });
    }
  }
  return out;
}

// ───────────────────────── Görünümler ─────────────────────────
type PlanView = ReturnType<typeof planView>;
function planView(plan: Plan, now: Date, os: { id: string; orderNo: string; sellerName: string; gross: number; status: string }[]) {
  const p = payoff(plan, now);
  return {
    id: plan.id,
    status: plan.status,
    statusLabel: PLAN_STATUS_LABEL[plan.status] ?? plan.status,
    termDays: plan.termDays,
    financed: plan.financed,
    principal: p.principal,
    fee: plan.fee,
    startAt: plan.startAt,
    dueDate: plan.dueDate,
    daysToDue: plan.dueDate ? daysToDue(plan.dueDate, now) : null,
    payoff: (OPEN_PLAN as readonly string[]).includes(plan.status) ? p : null,
    paidAt: plan.paidAt,
    paidAmount: plan.paidAmount,
    feePaid: plan.feePaid,
    lateFeePaid: plan.lateFeePaid,
    onTime: plan.status === "PAID" && !!plan.dueDate && !!plan.paidAt ? plan.paidAt <= plan.dueDate : null,
    reminders: [...plan.reminders].reverse(),
    repaymentIban: plan.repaymentIban,
    orders: os.map((o) => ({ ...o, financed: plan.allocations[o.id]?.financed ?? 0, reduced: plan.allocations[o.id]?.reduced ?? 0 })),
    createdAt: plan.createdAt,
  };
}

async function ordersOf(db: DbOrTx, checkoutIds: string[]) {
  if (!checkoutIds.length) return new Map<string, { id: string; orderNo: string; sellerName: string; gross: number; status: string }[]>();
  const rows = await db
    .select({ id: orders.id, checkoutId: orders.checkoutId, orderNo: orders.orderNo, gross: orders.gross, status: orders.status, sellerName: organizations.legalName })
    .from(orders)
    .innerJoin(organizations, eq(organizations.id, orders.sellerOrgId))
    .where(inArray(orders.checkoutId, checkoutIds));
  const m = new Map<string, { id: string; orderNo: string; sellerName: string; gross: number; status: string }[]>();
  for (const r of rows) (m.get(r.checkoutId) ?? m.set(r.checkoutId, []).get(r.checkoutId)!).push({ id: r.id, orderNo: r.orderNo, sellerName: r.sellerName, gross: r.gross, status: r.status });
  return m;
}

const ORDER_OF_STATUS: Record<string, number> = { OVERDUE: 0, COLLECTION: 1, ACTIVE: 2, PENDING: 3, PAID: 4, CLOSED: 5, CANCELLED: 6 };
const sortPlans = (a: PlanView, b: PlanView) =>
  (ORDER_OF_STATUS[a.status] ?? 9) - (ORDER_OF_STATUS[b.status] ?? 9) || (a.daysToDue ?? 1e9) - (b.daysToDue ?? 1e9) || +b.createdAt - +a.createdAt;

/** Alıcının vadeli alımları ve özeti */
export async function buyerPlans(db: DbOrTx, orgId: string, now: Date) {
  const plans = await db.select().from(vadePlans).where(and(eq(vadePlans.buyerOrgId, orgId), inArray(vadePlans.status, ["ACTIVE", "OVERDUE", "COLLECTION", "PAID", "CLOSED"])));
  const os = await ordersOf(db, plans.map((p) => p.checkoutId));
  const views = plans.map((p) => planView(p, now, os.get(p.checkoutId) ?? [])).sort(sortPlans);
  const open = views.filter((v) => v.payoff);
  const next = open.filter((v) => v.status === "ACTIVE").sort((a, b) => (a.daysToDue ?? 0) - (b.daysToDue ?? 0))[0];
  return {
    summary: {
      open: open.length,
      outstanding: open.reduce((s, v) => s + v.principal, 0),
      payoffToday: open.reduce((s, v) => s + (v.payoff?.total ?? 0), 0),
      overdue: open.filter((v) => v.status !== "ACTIVE").length,
      next: next ? { id: next.id, dueDate: next.dueDate, daysToDue: next.daysToDue, amount: payoff(plans.find((p) => p.id === next.id)!, next.dueDate!).total } : null,
      paidOnTime: views.filter((v) => v.onTime === true).length,
      paidLate: views.filter((v) => v.onTime === false).length,
    },
    plans: views,
    policy: VADE_POLICY.collection,
  };
}

/** Operasyon: vadeli alım portföyü */
export async function vadePortfolio(db: DbOrTx, now: Date) {
  const plans = await db.select().from(vadePlans).where(inArray(vadePlans.status, ["ACTIVE", "OVERDUE", "COLLECTION", "PAID", "CLOSED"]));
  const os = await ordersOf(db, plans.map((p) => p.checkoutId));
  const buyers = new Map(
    (plans.length ? await db.select({ id: organizations.id, name: organizations.legalName }).from(organizations).where(inArray(organizations.id, [...new Set(plans.map((p) => p.buyerOrgId))])) : []).map((o) => [o.id, o.name]),
  );
  const views = plans.map((p) => ({ ...planView(p, now, os.get(p.checkoutId) ?? []), buyer: { id: p.buyerOrgId, name: buyers.get(p.buyerOrgId) ?? "" } })).sort(sortPlans);
  const open = views.filter((v) => v.payoff);
  const paid = views.filter((v) => v.status === "PAID");
  const sum = (xs: typeof views, f: (v: (typeof views)[number]) => number) => xs.reduce((s, v) => s + f(v), 0);
  return {
    summary: {
      open: open.length,
      outstanding: sum(open, (v) => v.principal),
      dueIn7: open.filter((v) => v.status === "ACTIVE" && (v.daysToDue ?? 99) <= 7).length,
      overdue: open.filter((v) => v.status === "OVERDUE").length,
      overdueAmount: sum(open.filter((v) => v.status === "OVERDUE"), (v) => v.principal),
      collection: open.filter((v) => v.status === "COLLECTION").length,
      collectionAmount: sum(open.filter((v) => v.status === "COLLECTION"), (v) => v.principal),
      paid: paid.length,
      onTimeRate: paid.length ? paid.filter((v) => v.onTime).length / paid.length : null,
      feeEarned: sum(paid, (v) => v.feePaid),
      lateFeeEarned: sum(paid, (v) => v.lateFeePaid),
      financedTotal: sum(views, (v) => v.financed),
    },
    plans: views,
    policy: VADE_POLICY.collection,
  };
}

/** Vadeli alımı olan siparişin özeti (sipariş detayında alıcıya ve satıcıya) */
export async function vadeOfOrder(db: DbOrTx, orderId: string, checkoutId: string) {
  const [plan] = await db.select().from(vadePlans).where(eq(vadePlans.checkoutId, checkoutId));
  const a = plan?.allocations[orderId];
  if (!plan || !a) return null;
  return { planId: plan.id, termDays: plan.termDays, financed: a.financed, reduced: a.reduced, dueDate: plan.dueDate, status: plan.status, statusLabel: PLAN_STATUS_LABEL[plan.status] };
}

/** YALNIZCA DEMO: planın bütün tarihlerini `days` gün geriye alır (zaman ileri sarılmış gibi) */
export async function shiftPlan(db: DbOrTx, planId: string, days: number) {
  const plan = await loadPlan(db, planId);
  const back = (d: Date | null) => (d ? new Date(d.getTime() - days * DAY) : null);
  await db
    .update(vadePlans)
    .set({
      startAt: back(plan.startAt),
      dueDate: back(plan.dueDate),
      createdAt: back(plan.createdAt)!,
      reminders: plan.reminders.map((r) => ({ ...r, at: new Date(new Date(r.at).getTime() - days * DAY).toISOString() })),
    })
    .where(eq(vadePlans.id, plan.id));
}
