import { notifyOrg } from "../notify/service";
import {
  acceptanceWindowHours,
  assertTransition,
  computeSettlement,
  findCarrier,
  priceLine,
  PricingError,
  quoteBuyerCharge,
  roundHalfUp,
  SettlementError,
  sumLines,
  type DisputeReason,
  type OrderStatus,
  type PaymentMethod,
} from "@tedarikhub/shared";
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import type { AppContext } from "../../app";
import {
  checkouts,
  disputes,
  orderItems,
  orders,
  organizations,
  priceTiers,
  products,
  productVariants,
  refunds,
  settlements,
  shipments,
} from "../../db/schema";
import { AppError, audit, badRequest, conflict, ETTN_RE, forbidden, newDeliveryPin, newOrderNo, notFound, type DbOrTx } from "../../lib/core";
import { postLedger } from "./ledger";
import { vadePlans } from "../../db/schema";
import { allocateFinanced, buildVadeOffer } from "../vade/offer";
import { activatePlan, applyRefundToVade } from "../vade/plans";
import { VADE_POLICY } from "../vade/policy";

export interface CartItem {
  variantId: string;
  packs: number;
}

type OrderRow = typeof orders.$inferSelect;

// ───────────────────────── Sepet fiyatlama ─────────────────────────
export async function priceCart(db: DbOrTx, items: CartItem[]) {
  if (items.length === 0) throw badRequest("EMPTY_CART", "Sepet boş");
  const variantIds = [...new Set(items.map((i) => i.variantId))];
  if (variantIds.length !== items.length) throw badRequest("DUPLICATE_ITEM", "Aynı varyant sepette bir kez olmalı");

  const variants = await db.select().from(productVariants).where(inArray(productVariants.id, variantIds));
  const productIds = [...new Set(variants.map((v) => v.productId))];
  const [prods, tiers] = productIds.length
    ? await Promise.all([
        db.select().from(products).where(inArray(products.id, productIds)),
        db.select().from(priceTiers).where(inArray(priceTiers.productId, productIds)),
      ])
    : [[], []];
  const sellerIds = [...new Set(prods.map((p) => p.sellerOrgId))];
  const sellers = sellerIds.length
    ? await db.select().from(organizations).where(inArray(organizations.id, sellerIds))
    : [];

  const groups = new Map<string, { seller: (typeof sellers)[number]; lines: ReturnType<typeof buildLine>[] }>();

  function buildLine(item: CartItem) {
    const variant = variants.find((v) => v.id === item.variantId);
    if (!variant) throw badRequest("VARIANT_NOT_FOUND", "Sepetteki bir ürün artık mevcut değil");
    const product = prods.find((p) => p.id === variant.productId)!;
    if (product.status !== "ACTIVE") throw badRequest("PRODUCT_INACTIVE", `"${product.title}" satışta değil`);
    if (variant.stockPacks < item.packs) {
      throw badRequest("INSUFFICIENT_STOCK", `"${product.title}" (${variant.color}) için stok yetersiz: ${variant.stockPacks} paket`);
    }
    try {
      const price = priceLine(
        {
          piecesPerPack: product.piecesPerPack,
          moqPacks: product.moqPacks,
          tiers: tiers.filter((t) => t.productId === product.id),
          vatRate: product.vatRate,
          vatIncluded: product.vatIncluded,
        },
        item.packs,
      );
      return { product, variant, price };
    } catch (e) {
      if (e instanceof PricingError) throw badRequest("PRICING", `"${product.title}": ${e.message}`);
      throw e;
    }
  }

  for (const item of items) {
    const line = buildLine(item);
    const seller = sellers.find((s) => s.id === line.product.sellerOrgId)!;
    if (seller.verificationStatus !== "VERIFIED" || !seller.pspSubMerchantKey) {
      throw badRequest("SELLER_NOT_READY", `${seller.legalName} şu an satış yapamıyor`);
    }
    const g = groups.get(seller.id) ?? { seller, lines: [] };
    g.lines.push(line);
    groups.set(seller.id, g);
  }

  const sellerGroups = [...groups.values()].map((g) => ({ ...g, totals: sumLines(g.lines.map((l) => l.price)) }));
  const totals = sumLines(sellerGroups.map((g) => g.totals));
  return { sellerGroups, totals };
}

export function publicQuote(priced: Awaited<ReturnType<typeof priceCart>>, method: PaymentMethod, installments: number) {
  const charge = quoteBuyerCharge(priced.totals.gross, method, installments);
  return {
    sellers: priced.sellerGroups.map((g) => ({
      sellerId: g.seller.id,
      sellerName: g.seller.legalName,
      lines: g.lines.map((l) => ({
        variantId: l.variant.id,
        productId: l.product.id,
        title: l.product.title,
        color: l.variant.color,
        ...l.price,
      })),
      totals: g.totals,
    })),
    totals: priced.totals,
    charge,
  };
}

// ───────────────────────── Checkout ─────────────────────────
export async function createCheckout(
  ctx: AppContext,
  actor: { userId: string; orgId: string },
  input: {
    items: CartItem[];
    method: PaymentMethod;
    installments: number;
    shippingAddress: NonNullable<OrderRow["shippingAddress"]>;
    vade?: { days: number };
  },
) {
  const { db, integrations, clock } = ctx;
  const priced = await priceCart(db, input.items);
  // Aynı vergi numarasıyla açılmış alıcı hesabından kendi ürününü almak (sahte sipariş, güven puanı şişirme) engellenir
  const sellerIds = priced.sellerGroups.map((g) => g.seller.id);
  const parties = await db.select({ id: organizations.id, taxId: organizations.taxId }).from(organizations).where(inArray(organizations.id, [actor.orgId, ...sellerIds]));
  const buyerTax = parties.find((p) => p.id === actor.orgId)?.taxId;
  if (sellerIds.includes(actor.orgId) || parties.some((p) => p.id !== actor.orgId && buyerTax && p.taxId === buyerTax)) {
    throw badRequest("SELF_PURCHASE", "Kendi ürününüzü satın alamazsınız");
  }
  // Vadeli alım: teklif sunucuda yeniden hesaplanır (alıcı ekranda gördüğünden fazlasını vadeye alamaz)
  let vade: { days: number; financed: number; fee: number; allocation: Map<string, number> } | null = null;
  if (input.vade) {
    if (input.method === "CARD_INSTALLMENT") throw badRequest("VADE_METHOD", "Vadeli alımda peşin kısım kartla tek çekim ya da havaleyle ödenir");
    const offer = await buildVadeOffer({ db, operator: integrations.operator, now: clock.now() }, actor, priced);
    if (!offer.eligible) throw badRequest("VADE_NOT_ELIGIBLE", offer.blocker ?? "Bu sepet için vadeli alım açılmıyor");
    const term = offer.terms.find((t) => t.days === input.vade!.days);
    if (!term?.available) throw badRequest("VADE_TERM", term?.reason ?? "Bu vade seçilemez");
    vade = { days: term.days, financed: offer.financed, fee: term.fee, allocation: allocateFinanced(offer.orders, offer.financed) };
  }
  const charge = quoteBuyerCharge(priced.totals.gross - (vade?.financed ?? 0), input.method, vade ? 1 : input.installments);

  const result = await db.transaction(async (tx) => {
    const [checkout] = await tx
      .insert(checkouts)
      .values({
        buyerOrgId: actor.orgId,
        method: input.method,
        installments: charge.installments,
        goodsGross: charge.goodsGross,
        installmentFee: charge.installmentFee,
        total: charge.total,
        financed: vade?.financed ?? 0,
      })
      .returning();
    const createdOrders: OrderRow[] = [];
    for (const g of priced.sellerGroups) {
      const [order] = await tx
        .insert(orders)
        .values({
          orderNo: newOrderNo(clock.now()),
          checkoutId: checkout!.id,
          buyerOrgId: actor.orgId,
          sellerOrgId: g.seller.id,
          method: input.method,
          net: g.totals.net,
          vat: g.totals.vat,
          gross: g.totals.gross,
          shippingAddress: input.shippingAddress,
          deliveryPin: newDeliveryPin(),
        })
        .returning();
      await tx.insert(orderItems).values(
        g.lines.map((l) => ({
          orderId: order!.id,
          productId: l.product.id,
          variantId: l.variant.id,
          titleSnapshot: l.product.title,
          color: l.variant.color,
          packType: l.product.packType,
          piecesPerPack: l.product.piecesPerPack,
          assortment: l.product.assortment,
          packs: l.price.packs,
          pieces: l.price.pieces,
          unitPrice: l.price.unitPrice,
          vatRate: l.product.vatRate,
          net: l.price.net,
          vat: l.price.vat,
          gross: l.price.gross,
        })),
      );
      createdOrders.push(order!);
    }
    if (vade) {
      const allocations: Record<string, { financed: number; reduced: number }> = {};
      for (const o of createdOrders) {
        const f = vade.allocation.get(o.sellerOrgId);
        if (f) allocations[o.id] = { financed: f, reduced: 0 };
      }
      await tx.insert(vadePlans).values({
        checkoutId: checkout!.id,
        buyerOrgId: actor.orgId,
        termDays: vade.days,
        financed: vade.financed,
        fee: vade.fee,
        monthlyRate: String(VADE_POLICY.monthlyRate),
        partner: integrations.financing.name,
        allocations,
      });
    }
    return { checkout: checkout!, orders: createdOrders };
  });

  const psp = await integrations.psp.initPayment({
    checkoutId: result.checkout.id,
    method: input.method,
    installments: charge.installments,
    total: charge.total,
    splits: result.orders.map((o) => ({
      orderId: o.id,
      subMerchantKey: priced.sellerGroups.find((g) => g.seller.id === o.sellerOrgId)!.seller.pspSubMerchantKey!,
      amount: o.gross,
    })),
  });
  await db
    .update(checkouts)
    .set({ pspPaymentId: psp.pspPaymentId, virtualIban: psp.virtualIban ?? null })
    .where(eq(checkouts.id, result.checkout.id));

  // Sepetin tamamı vadeye alındıysa alıcının şimdi ödeyeceği bir şey yok: ortağın ödemesiyle sipariş hemen kesinleşir
  const paid = charge.total === 0;
  if (paid) await handlePaymentSucceeded(ctx, psp.pspPaymentId, 0);

  return {
    checkoutId: result.checkout.id,
    orderIds: result.orders.map((o) => o.id),
    charge,
    financed: vade?.financed ?? 0,
    vade: vade ? { days: vade.days, fee: vade.fee, dueTotal: vade.financed + vade.fee } : null,
    paid,
    paymentPageUrl: paid ? undefined : psp.paymentPageUrl,
    virtualIban: paid ? undefined : psp.virtualIban,
  };
}

/** PSP webhook'u: ödeme başarılı (3DS tamamlandı / havale havuza düştü). Idempotent. */
export async function handlePaymentSucceeded(ctx: AppContext, pspPaymentId: string, paidAmount: number) {
  const { db, clock } = ctx;
  const r = await db.transaction(async (tx) => {
    const checkout = await tx.query.checkouts.findFirst({ where: eq(checkouts.pspPaymentId, pspPaymentId) });
    if (!checkout) throw notFound("Ödeme");
    if (checkout.status === "PAID") return { alreadyProcessed: true };
    if (paidAmount !== checkout.total) {
      // Havalede eksik/fazla tutar: otomatik eşleştirme yapılmaz, operasyona düşer
      await audit(tx, null, "PAYMENT_AMOUNT_MISMATCH", "checkout", checkout.id, { paidAmount, expected: checkout.total });
      throw conflict("AMOUNT_MISMATCH", "Ödenen tutar sipariş tutarıyla eşleşmiyor");
    }
    const now = clock.now();
    await tx.update(checkouts).set({ status: "PAID", paidAt: now }).where(eq(checkouts.id, checkout.id));
    const os = await tx.select().from(orders).where(eq(orders.checkoutId, checkout.id));
    for (const o of os) {
      assertTransition(o.status, "PAID_HELD");
      await tx.update(orders).set({ status: "PAID_HELD", paidAt: now }).where(eq(orders.id, o.id));
      const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, o.id));
      for (const it of items) {
        await tx
          .update(productVariants)
          .set({ stockPacks: sql`greatest(${productVariants.stockPacks} - ${it.packs}, 0)` })
          .where(eq(productVariants.id, it.variantId));
      }
    }
    // Vadeli kısım finansman ortağından emanete gelir; plan bugünden itibaren işler
    const plan = checkout.financed > 0 ? await activatePlan(ctx, tx, checkout.id, now) : null;
    const vade = plan?.dueDate ? { planId: plan.id, financed: plan.financed, dueDate: plan.dueDate } : null;
    await postLedger(tx, `Ödeme alındı (checkout ${checkout.id})`, [
      { account: "PSP_ESCROW", debit: checkout.total },
      ...(checkout.financed > 0 ? [{ account: "PSP_ESCROW" as const, debit: checkout.financed, orgId: checkout.buyerOrgId }] : []),
      ...os.map((o) => ({ account: "ORDER_LIABILITY" as const, credit: o.gross, orgId: o.sellerOrgId, orderId: o.id })),
      { account: "INSTALLMENT_FEE_PASSTHROUGH", credit: checkout.installmentFee },
    ]);
    await audit(tx, null, "PAYMENT_SUCCEEDED", "checkout", checkout.id, { total: checkout.total, financed: checkout.financed });
    return {
      alreadyProcessed: false,
      orderIds: os.map((o) => o.id),
      notices: { buyerOrgId: checkout.buyerOrgId, checkoutId: checkout.id, orders: os.map((o) => ({ id: o.id, orderNo: o.orderNo, sellerOrgId: o.sellerOrgId, gross: o.gross })), vade },
    };
  });
  if (!("notices" in r) || !r.notices) return r;
  // İşlem kaydedildikten sonra: satıcıya "ödeme emanette, kargoya ver", vadeli alımda alıcıya son ödeme günü
  const { notices, ...out } = r;
  for (const o of notices.orders) {
    await notifyOrg(ctx, o.sellerOrgId, {
      kind: "odeme_alindi",
      text: `Al Götür: ${o.orderNo} numaralı siparişin ödemesi (${formatKurus(o.gross)}) emanete alındı. Faturayı kesip kargoya verebilirsiniz; tutar alıcının teslim onayından sonra hesabınıza geçer.`,
      entity: "order",
      entityId: o.id,
    });
  }
  if (notices.vade) {
    await notifyOrg(ctx, notices.buyerOrgId, {
      kind: "vade_basladi",
      text: `Al Götür: ${formatKurus(notices.vade.financed)} tutarındaki vadeli alımınız başladı. Son ödeme günü ${notices.vade.dueDate.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Istanbul" })}.`,
      entity: "vade_plan",
      entityId: notices.vade.planId,
    });
  }
  return out;
}

const formatKurus = (k: number) => `${(k / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;

// ───────────────────────── Yardımcılar ─────────────────────────
async function loadOrderForUpdate(db: DbOrTx, orderId: string) {
  const [o] = await db.select().from(orders).where(eq(orders.id, orderId)).for("update");
  if (!o) throw notFound("Sipariş");
  return o;
}

function assertSeller(o: OrderRow, orgId: string) {
  if (o.sellerOrgId !== orgId) throw forbidden();
}
function assertBuyer(o: OrderRow, orgId: string) {
  if (o.buyerOrgId !== orgId) throw forbidden();
}

async function setStatus(db: DbOrTx, o: OrderRow, to: OrderStatus, extra: Partial<OrderRow> = {}) {
  assertTransition(o.status, to);
  await db
    .update(orders)
    .set({ ...extra, status: to })
    .where(eq(orders.id, o.id));
}

async function releasedSoFar(db: DbOrTx, orderId: string) {
  const [r] = await db
    .select({
      gross: sql<number>`coalesce(sum(${settlements.goodsGross}), 0)`.mapWith(Number),
      net: sql<number>`coalesce(sum(${settlements.goodsNet}), 0)`.mapWith(Number),
    })
    .from(settlements)
    .where(eq(settlements.orderId, orderId));
  return r ?? { gross: 0, net: 0 };
}

/** Bloke tutarın bir kısmını/tamamını satıcıya serbest bırakır ve hakediş dökümünü deftere işler. */
async function releaseToSeller(
  ctx: AppContext,
  tx: DbOrTx,
  o: OrderRow,
  part: { gross: number; net: number },
  kind: "PARTIAL_RELEASE" | "FINAL_RELEASE",
) {
  if (part.gross <= 0) return null;
  if (!o.invoiceEttn) throw badRequest("INVOICE_REQUIRED", "Faturası yüklenmemiş siparişin ödemesi aktarılamaz");
  const seller = await tx.query.organizations.findFirst({ where: eq(organizations.id, o.sellerOrgId) });
  const checkout = await tx.query.checkouts.findFirst({ where: eq(checkouts.id, o.checkoutId) });
  if (!seller?.pspSubMerchantKey || !checkout?.pspPaymentId) throw new AppError(500, "PSP_STATE", "PSP hesabı eksik");

  let s;
  try {
    s = computeSettlement(part, o.method, ctx.feeConfig, seller.platformFeeRateOverride ?? undefined);
  } catch (e) {
    if (e instanceof SettlementError) throw badRequest("SETTLEMENT", e.message);
    throw e;
  }
  const rel = await ctx.integrations.psp.release({
    pspPaymentId: checkout.pspPaymentId,
    orderId: o.id,
    subMerchantKey: seller.pspSubMerchantKey,
    payout: s.payout,
  });
  await tx.insert(settlements).values({
    orderId: o.id,
    kind,
    goodsGross: part.gross,
    goodsNet: part.net,
    platformFee: s.platformFee,
    platformFeeVat: s.platformFeeVat,
    paymentFee: s.paymentFee,
    stopaj: s.stopaj,
    payout: s.payout,
    pspReleaseRef: rel.ref,
  });
  await postLedger(tx, `Hakediş ${kind} (sipariş ${o.orderNo})`, [
    { account: "ORDER_LIABILITY", debit: part.gross, orgId: o.sellerOrgId, orderId: o.id },
    { account: "SELLER_PAYABLE", credit: s.payout, orgId: o.sellerOrgId, orderId: o.id },
    { account: "PLATFORM_FEE_REVENUE", credit: s.platformFee, orderId: o.id },
    { account: "PLATFORM_FEE_VAT_PAYABLE", credit: s.platformFeeVat, orderId: o.id },
    { account: "PAYMENT_FEE", credit: s.paymentFee, orderId: o.id },
    { account: "STOPAJ_PAYABLE", credit: s.stopaj, orgId: o.sellerOrgId, orderId: o.id },
  ]);
  return s;
}

async function refundToBuyer(ctx: AppContext, tx: DbOrTx, o: OrderRow, amount: number, reason: string) {
  if (amount <= 0) return;
  const checkout = await tx.query.checkouts.findFirst({ where: eq(checkouts.id, o.checkoutId) });
  if (!checkout?.pspPaymentId) throw new AppError(500, "PSP_STATE", "PSP ödeme kaydı eksik");
  // Vadeli alınan siparişte iade önce alıcının ortağa borcundan düşer; kalan alıcıya döner
  const toPartner = checkout.financed > 0 ? await applyRefundToVade(ctx, tx, o.id, checkout.id, amount) : 0;
  const r = await ctx.integrations.psp.refund({ pspPaymentId: checkout.pspPaymentId, orderId: o.id, amount });
  await tx.insert(refunds).values({ orderId: o.id, amount, reason: toPartner ? `${reason} (${toPartner / 100} TL vadeli borçtan düşüldü)` : reason, pspRefundRef: r.ref });
  await postLedger(tx, `İade (sipariş ${o.orderNo})`, [
    { account: "ORDER_LIABILITY", debit: amount, orgId: o.sellerOrgId, orderId: o.id },
    ...(amount - toPartner > 0 ? [{ account: "BUYER_REFUND" as const, credit: amount - toPartner, orgId: o.buyerOrgId, orderId: o.id }] : []),
    ...(toPartner > 0 ? [{ account: "VADE_PARTNER_REFUND" as const, credit: toPartner, orgId: o.buyerOrgId, orderId: o.id }] : []),
  ]);
}

/** Satıcının tamamlanan sipariş sayısı (bloke süresi kademesini belirler). */
async function bumpCompleted(tx: DbOrTx, sellerOrgId: string) {
  await tx
    .update(organizations)
    .set({ completedOrderCount: sql`${organizations.completedOrderCount} + 1` })
    .where(eq(organizations.id, sellerOrgId));
}

async function completeWithFullRelease(ctx: AppContext, tx: DbOrTx, o: OrderRow, actor: string | null, how: string) {
  const done = await releasedSoFar(tx, o.id);
  await releaseToSeller(ctx, tx, o, { gross: o.gross - done.gross, net: o.net - done.net }, "FINAL_RELEASE");
  await setStatus(tx, o, "COMPLETED", { completedAt: ctx.clock.now() });
  await bumpCompleted(tx, o.sellerOrgId);
  await audit(tx, actor, how, "order", o.id);
}

// ───────────────────────── Satıcı aksiyonları ─────────────────────────
export async function attachInvoice(ctx: AppContext, actor: { userId: string; orgId: string }, orderId: string, ettn: string, url?: string) {
  if (!ETTN_RE.test(ettn)) throw badRequest("INVALID_ETTN", "ETTN biçimi geçersiz (UUID olmalı)");
  return ctx.db.transaction(async (tx) => {
    const o = await loadOrderForUpdate(tx, orderId);
    assertSeller(o, actor.orgId);
    if (!["PAID_HELD", "SHIPPED", "DELIVERED", "DISPUTED"].includes(o.status)) {
      throw badRequest("INVALID_STATE", "Bu aşamada fatura eklenemez");
    }
    await tx.update(orders).set({ invoiceEttn: ettn, invoiceUrl: url ?? null }).where(eq(orders.id, o.id));
    await audit(tx, actor.userId, "ATTACH_INVOICE", "order", o.id, { ettn });
    return { ok: true };
  });
}

export async function shipOrder(
  ctx: AppContext,
  actor: { userId: string; orgId: string },
  orderId: string,
  input: { carrierCode: string; trackingNumber?: string; proofPhotoUrl?: string },
) {
  const carrier = findCarrier(input.carrierCode);
  if (!carrier) throw badRequest("INVALID_CARRIER", "Kargo firması listede yok");
  if (carrier.mode === "PARCEL") {
    if (!input.trackingNumber) throw badRequest("TRACKING_REQUIRED", "Kargo takip numarası zorunlu");
    if (carrier.trackingNumberPattern && !carrier.trackingNumberPattern.test(input.trackingNumber)) {
      throw badRequest("INVALID_TRACKING", `${carrier.name} takip numarası biçimi geçersiz`);
    }
  } else if (!input.proofPhotoUrl) {
    throw badRequest("PROOF_REQUIRED", "Ambar/araç gönderiminde ambar fişi fotoğrafı zorunlu");
  }
  return ctx.db.transaction(async (tx) => {
    const o = await loadOrderForUpdate(tx, orderId);
    assertSeller(o, actor.orgId);
    // Karar 5: faturasız sevk yok
    if (!o.invoiceEttn) throw badRequest("INVOICE_REQUIRED", "Kargolamadan önce e-Fatura/e-Arşiv ETTN'si eklenmeli");
    const now = ctx.clock.now();
    await tx.insert(shipments).values({
      orderId: o.id,
      carrierCode: carrier.code,
      mode: carrier.mode,
      platformContracted: carrier.platformContracted,
      trackingNumber: input.trackingNumber ?? null,
      proofPhotoUrl: input.proofPhotoUrl ?? null,
      shippedAt: now,
    });
    await setStatus(tx, o, "SHIPPED", { shippedAt: now });
    await audit(tx, actor.userId, "SHIP", "order", o.id, { carrier: carrier.code });
    return { ok: true };
  });
}

async function markDelivered(ctx: AppContext, tx: DbOrTx, o: OrderRow, evidence: string, at: Date, carrierInfo?: { weightKg?: string; desi?: string }) {
  const seller = await tx.query.organizations.findFirst({ where: eq(organizations.id, o.sellerOrgId) });
  const hours = acceptanceWindowHours(seller?.completedOrderCount ?? 0);
  const autoAcceptAt = new Date(at.getTime() + hours * 3_600_000);
  await setStatus(tx, o, "DELIVERED", { deliveredAt: at, acceptanceHours: hours, autoAcceptAt });
  await tx
    .update(shipments)
    .set({ deliveredAt: at, deliveryEvidence: evidence, carrierWeightKg: carrierInfo?.weightKg, carrierDesi: carrierInfo?.desi })
    .where(eq(shipments.orderId, o.id));
  return { autoAcceptAt, acceptanceHours: hours };
}

/** Ambar / kendi aracı: alıcının PIN kodu ile teslim (Karar 9) */
export async function deliverWithPin(ctx: AppContext, actor: { userId: string; orgId: string }, orderId: string, pin: string) {
  return ctx.db.transaction(async (tx) => {
    const o = await loadOrderForUpdate(tx, orderId);
    assertSeller(o, actor.orgId);
    const shipment = await tx.query.shipments.findFirst({ where: eq(shipments.orderId, o.id) });
    if (!shipment || shipment.mode === "PARCEL") {
      throw badRequest("PIN_NOT_APPLICABLE", "Kargo gönderilerinde teslim, kargo firmasından otomatik alınır");
    }
    if (pin !== o.deliveryPin) {
      await audit(tx, actor.userId, "WRONG_DELIVERY_PIN", "order", o.id);
      throw badRequest("WRONG_PIN", "Teslimat kodu hatalı");
    }
    const r = await markDelivered(ctx, tx, o, "PIN", ctx.clock.now());
    await audit(tx, actor.userId, "DELIVER_PIN", "order", o.id);
    return r;
  });
}

export async function cancelBySeller(ctx: AppContext, actor: { userId: string; orgId: string }, orderId: string, reason: string) {
  return ctx.db.transaction(async (tx) => {
    const o = await loadOrderForUpdate(tx, orderId);
    assertSeller(o, actor.orgId);
    if (o.status !== "PAID_HELD") throw badRequest("INVALID_STATE", "Yalnızca kargolanmamış sipariş iptal edilebilir");
    await refundToBuyer(ctx, tx, o, o.gross, `Satıcı iptali: ${reason}`);
    const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, o.id));
    for (const it of items) {
      await tx
        .update(productVariants)
        .set({ stockPacks: sql`${productVariants.stockPacks} + ${it.packs}` })
        .where(eq(productVariants.id, it.variantId));
    }
    await setStatus(tx, o, "CANCELLED", { cancelledAt: ctx.clock.now(), cancelReason: reason });
    await audit(tx, actor.userId, "CANCEL_BY_SELLER", "order", o.id, { reason });
    return { ok: true };
    // Not: Taksit vade farkı iadesi PSP'nin iptal/iade kurallarına tabidir; PSP seçiminde netleştirilecek.
  });
}

// ───────────────────────── Alıcı aksiyonları ─────────────────────────
/** "Malı eksiksiz teslim aldım" — Hızlı Onay (Karar 13) */
export async function confirmReceipt(ctx: AppContext, actor: { userId: string; orgId: string }, orderId: string) {
  return ctx.db.transaction(async (tx) => {
    let o = await loadOrderForUpdate(tx, orderId);
    assertBuyer(o, actor.orgId);
    if (o.status === "SHIPPED") {
      // Kargo API'si henüz teslim bildirmediyse alıcı onayı teslim kanıtı sayılır
      await markDelivered(ctx, tx, o, "BUYER_CONFIRM", ctx.clock.now());
      o = await loadOrderForUpdate(tx, orderId);
    }
    if (o.status !== "DELIVERED") throw badRequest("INVALID_STATE", "Bu sipariş onaylanamaz");
    await completeWithFullRelease(ctx, tx, o, actor.userId, "BUYER_CONFIRM");
    return { ok: true };
  });
}

/**
 * Karar 17: Kısmi itiraz. Yalnızca eksik/yanlış/ayıplı üründe, kesintisiz açılış videosuyla açılır.
 * İtiraz edilen tutar blokede kalır, kalan tutar hemen satıcıya serbest bırakılır.
 */
export async function openDispute(
  ctx: AppContext,
  actor: { userId: string; orgId: string },
  orderId: string,
  input: { reason: DisputeReason; description: string; unboxingVideoUrl: string; claimedGross: number },
) {
  return ctx.db.transaction(async (tx) => {
    const o = await loadOrderForUpdate(tx, orderId);
    assertBuyer(o, actor.orgId);
    if (o.status !== "SHIPPED" && o.status !== "DELIVERED") {
      throw badRequest("INVALID_STATE", "Bu aşamada itiraz açılamaz");
    }
    if (o.autoAcceptAt && ctx.clock.now() > o.autoAcceptAt) {
      throw badRequest("WINDOW_CLOSED", "İtiraz süresi doldu");
    }
    if (input.claimedGross <= 0 || input.claimedGross > o.gross) {
      throw badRequest("INVALID_AMOUNT", "İtiraz tutarı sipariş tutarını aşamaz");
    }
    await tx.insert(disputes).values({
      orderId: o.id,
      openedByUserId: actor.userId,
      reason: input.reason,
      description: input.description,
      unboxingVideoUrl: input.unboxingVideoUrl,
      claimedGross: input.claimedGross,
    });
    // Uyuşmazlık dışı kısmın serbest bırakılması (fatura varsa; sevk için fatura zaten zorunlu)
    const undisputedGross = o.gross - input.claimedGross;
    const undisputedNet = roundHalfUp((o.net * undisputedGross) / o.gross);
    const s = await releaseToSeller(ctx, tx, o, { gross: undisputedGross, net: undisputedNet }, "PARTIAL_RELEASE");
    await setStatus(tx, o, "DISPUTED");
    await audit(tx, actor.userId, "OPEN_DISPUTE", "order", o.id, { ...input });
    return { heldGross: input.claimedGross, releasedGross: undisputedGross, releasedPayout: s?.payout ?? 0 };
  });
}

/** Operasyon ekibi kararı (Karar 17: MVP'de manuel). */
export async function resolveDispute(
  ctx: AppContext,
  actor: { userId: string },
  orderId: string,
  input: { refundGross: number; note: string },
) {
  return ctx.db.transaction(async (tx) => {
    const o = await loadOrderForUpdate(tx, orderId);
    if (o.status !== "DISPUTED") throw badRequest("INVALID_STATE", "Açık itiraz yok");
    const d = await tx.query.disputes.findFirst({ where: eq(disputes.orderId, o.id) });
    if (!d || d.status !== "OPEN") throw badRequest("INVALID_STATE", "Açık itiraz yok");
    if (input.refundGross < 0 || input.refundGross > d.claimedGross) {
      throw badRequest("INVALID_AMOUNT", "İade tutarı itiraz tutarını aşamaz");
    }
    await refundToBuyer(ctx, tx, o, input.refundGross, `İtiraz kararı: ${input.note}`);
    const done = await releasedSoFar(tx, o.id);
    const refundNet = roundHalfUp((o.net * input.refundGross) / o.gross);
    const remainingGross = o.gross - done.gross - input.refundGross;
    const remainingNet = o.net - done.net - refundNet;
    await releaseToSeller(ctx, tx, o, { gross: remainingGross, net: remainingNet }, "FINAL_RELEASE");
    await tx
      .update(disputes)
      .set({
        status: "RESOLVED",
        refundGross: input.refundGross,
        resolutionNote: input.note,
        resolvedBy: actor.userId,
        resolvedAt: ctx.clock.now(),
      })
      .where(eq(disputes.id, d.id));
    await setStatus(tx, o, "COMPLETED", { completedAt: ctx.clock.now() });
    if (input.refundGross === 0) await bumpCompleted(tx, o.sellerOrgId);
    await audit(tx, actor.userId, "RESOLVE_DISPUTE", "order", o.id, input);
    return { refunded: input.refundGross, releasedGross: remainingGross };
  });
}

// ───────────────────────── Zamanlanmış işler ─────────────────────────
/** Kargo API'sinden teslim bilgisi çekme (cron: 15 dk) */
export async function syncCarrierDeliveries(ctx: AppContext) {
  const rows = await ctx.db
    .select({ order: orders, shipment: shipments })
    .from(orders)
    .innerJoin(shipments, eq(shipments.orderId, orders.id))
    .where(and(eq(orders.status, "SHIPPED"), eq(shipments.mode, "PARCEL")));
  let delivered = 0;
  for (const { order, shipment } of rows) {
    const r = await ctx.integrations.carrier.track(shipment.carrierCode, shipment.trackingNumber!);
    if (r.status !== "DELIVERED") continue;
    await ctx.db.transaction(async (tx) => {
      const o = await loadOrderForUpdate(tx, order.id);
      if (o.status !== "SHIPPED") return;
      await markDelivered(ctx, tx, o, "CARRIER_API", r.deliveredAt ?? ctx.clock.now(), { weightKg: r.weightKg, desi: r.desi });
    });
    delivered++;
  }
  return { checked: rows.length, delivered };
}

/** Kabul penceresi dolan siparişlerde otomatik onay ve hakediş (cron: saatlik) */
export async function autoReleaseDue(ctx: AppContext) {
  const due = await ctx.db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.status, "DELIVERED"), lte(orders.autoAcceptAt, ctx.clock.now())));
  let released = 0;
  const failures: { orderId: string; error: string }[] = [];
  for (const { id } of due) {
    try {
      await ctx.db.transaction(async (tx) => {
        const o = await loadOrderForUpdate(tx, id);
        if (o.status !== "DELIVERED") return;
        await completeWithFullRelease(ctx, tx, o, null, "AUTO_ACCEPT");
      });
      released++;
    } catch (e) {
      failures.push({ orderId: id, error: (e as Error).message });
    }
  }
  return { due: due.length, released, failures };
}
