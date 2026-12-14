import { CARRIERS, DISPUTE_REASONS } from "@tedarikhub/shared";
import { desc, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth, requireOrgType } from "../../app";
import { disputes, orderItems, orders, organizations, settlements, shipments } from "../../db/schema";
import { AppError, forbidden, notFound } from "../../lib/core";
import {
  attachInvoice,
  cancelBySeller,
  confirmReceipt,
  createCheckout,
  deliverWithPin,
  handlePaymentSucceeded,
  openDispute,
  priceCart,
  publicQuote,
  shipOrder,
} from "./service";
import { vadeOfOrder } from "../vade/plans";

const cartItems = z.array(z.object({ variantId: z.uuid(), packs: z.number().int().positive() })).min(1).max(100);
const paymentSchema = z.object({
  method: z.enum(["CARD", "CARD_INSTALLMENT", "BANK_TRANSFER"]),
  installments: z.number().int().min(1).max(12).default(1),
});
const quoteSchema = z.object({ items: cartItems }).extend(paymentSchema.shape);
const checkoutSchema = quoteSchema.extend({
  shippingAddress: z.object({
    fullName: z.string().min(2),
    phone: z.string().min(10),
    city: z.string().min(2),
    district: z.string().min(2),
    line: z.string().min(5),
  }),
  /** Vadeli alım: sepetin vadeye uygun kısmı finansman ortağına, kalanı seçilen yöntemle şimdi */
  vade: z.object({ days: z.number().int().positive() }).optional(),
});

export async function tradeRoutes(app: FastifyInstance) {
  const ctx = app.ctx;
  const { db } = ctx;

  app.get("/meta/carriers", async () =>
    CARRIERS.map(({ code, name, mode, platformContracted }) => ({ code, name, mode, platformContracted })),
  );
  app.get("/meta/payment-options", async () => ({
    methods: ["CARD", "CARD_INSTALLMENT", "BANK_TRANSFER"],
    installmentRates: ctx.feeConfig.installmentRates,
  }));

  // ── Alıcı: sepet / ödeme ──
  app.post("/checkout/quote", { preHandler: requireOrgType("BUYER") }, async (req) => {
    const body = quoteSchema.parse(req.body);
    const priced = await priceCart(db, body.items);
    return publicQuote(priced, body.method, body.installments);
  });

  app.post("/checkout", { preHandler: requireOrgType("BUYER") }, async (req, reply) => {
    const body = checkoutSchema.parse(req.body);
    const r = await createCheckout(ctx, req.user, body);
    return reply.status(201).send(r);
  });

  /** PSP webhook (imzalı). Gerçek PSP'de ödeme/havale bildirim formatına göre uyarlanır. */
  app.post("/webhooks/psp", async (req) => {
    const signature = req.headers["x-psp-signature"] as string | undefined;
    if (!ctx.integrations.psp.verifyWebhook(signature, JSON.stringify(req.body))) {
      throw new AppError(401, "BAD_SIGNATURE", "Geçersiz imza");
    }
    const body = z
      .object({ event: z.literal("payment.succeeded"), pspPaymentId: z.string(), amount: z.number().int() })
      .parse(req.body);
    return handlePaymentSucceeded(ctx, body.pspPaymentId, body.amount);
  });

  // ── Sipariş listeleri ──
  app.get("/orders", { preHandler: requireOrgType("BUYER") }, async (req) => listOrders("buyer", req.user.orgId));
  app.get("/seller/orders", { preHandler: requireOrgType("SELLER") }, async (req) => listOrders("seller", req.user.orgId));

  async function listOrders(side: "buyer" | "seller", orgId: string) {
    const rows = await db
      .select()
      .from(orders)
      .where(eq(side === "buyer" ? orders.buyerOrgId : orders.sellerOrgId, orgId))
      .orderBy(desc(orders.createdAt))
      .limit(200);
    const counterpartIds = [...new Set(rows.map((o) => (side === "buyer" ? o.sellerOrgId : o.buyerOrgId)))];
    const orgs = counterpartIds.length
      ? await db
          .select({ id: organizations.id, legalName: organizations.legalName, city: organizations.city })
          .from(organizations)
          .where(inArray(organizations.id, counterpartIds))
      : [];
    return rows
      .filter((o) => o.status !== "PENDING_PAYMENT" || side === "buyer")
      .map((o) => ({
        id: o.id,
        orderNo: o.orderNo,
        status: o.status,
        gross: o.gross,
        createdAt: o.createdAt,
        autoAcceptAt: o.autoAcceptAt,
        counterpart: orgs.find((x) => x.id === (side === "buyer" ? o.sellerOrgId : o.buyerOrgId)),
      }));
  }

  app.get<{ Params: { id: string } }>("/orders/:id", { preHandler: requireAuth }, async (req) => {
    const id = z.uuid().parse(req.params.id);
    const o = await db.query.orders.findFirst({ where: eq(orders.id, id) });
    if (!o) throw notFound("Sipariş");
    const isBuyer = o.buyerOrgId === req.user.orgId;
    const isSeller = o.sellerOrgId === req.user.orgId;
    if (!isBuyer && !isSeller && req.user.orgType !== "PLATFORM") throw forbidden();
    const [items, shipment, dispute, settles, seller, buyer, vade] = await Promise.all([
      db.select().from(orderItems).where(eq(orderItems.orderId, id)),
      db.query.shipments.findFirst({ where: eq(shipments.orderId, id) }),
      db.query.disputes.findFirst({ where: eq(disputes.orderId, id) }),
      db.select().from(settlements).where(eq(settlements.orderId, id)),
      db.query.organizations.findFirst({ where: eq(organizations.id, o.sellerOrgId) }),
      db.query.organizations.findFirst({ where: eq(organizations.id, o.buyerOrgId) }),
      vadeOfOrder(db, id, o.checkoutId),
    ]);
    const { deliveryPin, ...rest } = o;
    return {
      ...rest,
      // Teslimat kodu yalnızca alıcıya gösterilir; ambar/araç teslimatında satıcıya sözlü verilir
      deliveryPin: isBuyer ? deliveryPin : undefined,
      items,
      shipment: shipment ?? null,
      dispute: dispute ?? null,
      settlements: isSeller || req.user.orgType === "PLATFORM" ? settles : undefined,
      seller: seller && { id: seller.id, legalName: seller.legalName, city: seller.city },
      buyer: buyer && { id: buyer.id, legalName: buyer.legalName, city: buyer.city },
      // Satıcı yalnızca siparişin vadeli alındığını görür; alıcının vade durumu ona açılmaz
      vade: vade && (isSeller ? { termDays: vade.termDays, financed: vade.financed } : vade),
    };
  });

  // ── Satıcı aksiyonları ──
  const sellerOnly = { preHandler: requireOrgType("SELLER") };
  app.post<{ Params: { id: string } }>("/seller/orders/:id/invoice", sellerOnly, async (req) => {
    const body = z.object({ ettn: z.string(), url: z.url().optional() }).parse(req.body);
    return attachInvoice(ctx, req.user, z.uuid().parse(req.params.id), body.ettn, body.url);
  });
  app.post<{ Params: { id: string } }>("/seller/orders/:id/ship", sellerOnly, async (req) => {
    const body = z
      .object({ carrierCode: z.string(), trackingNumber: z.string().optional(), proofPhotoUrl: z.url().optional() })
      .parse(req.body);
    return shipOrder(ctx, req.user, z.uuid().parse(req.params.id), body);
  });
  app.post<{ Params: { id: string } }>("/seller/orders/:id/deliver-with-pin", sellerOnly, async (req) => {
    const body = z.object({ pin: z.string().regex(/^\d{6}$/) }).parse(req.body);
    return deliverWithPin(ctx, req.user, z.uuid().parse(req.params.id), body.pin);
  });
  app.post<{ Params: { id: string } }>("/seller/orders/:id/cancel", sellerOnly, async (req) => {
    const body = z.object({ reason: z.string().min(3) }).parse(req.body);
    return cancelBySeller(ctx, req.user, z.uuid().parse(req.params.id), body.reason);
  });

  // ── Alıcı aksiyonları ──
  const buyerOnly = { preHandler: requireOrgType("BUYER") };
  app.post<{ Params: { id: string } }>("/orders/:id/confirm", buyerOnly, async (req) =>
    confirmReceipt(ctx, req.user, z.uuid().parse(req.params.id)),
  );
  app.post<{ Params: { id: string } }>("/orders/:id/dispute", buyerOnly, async (req) => {
    const body = z
      .object({
        reason: z.enum(DISPUTE_REASONS),
        description: z.string().min(10),
        unboxingVideoUrl: z.url({ message: "Kesintisiz açılış videosu zorunlu" }),
        claimedGross: z.number().int().positive(),
      })
      .parse(req.body);
    return openDispute(ctx, req.user, z.uuid().parse(req.params.id), body);
  });
}
