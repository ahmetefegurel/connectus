import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/** Para: kuruş cinsinden bigint (number olarak okunur, 2^53 sınırı B2B için fazlasıyla yeterli). */
const money = (name: string) => bigint(name, { mode: "number" }).notNull().default(0);
const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// ───────────────────────── Identity & KYB ─────────────────────────
export const orgTypeEnum = pgEnum("org_type", ["BUYER", "SELLER", "PLATFORM"]);
export const taxIdTypeEnum = pgEnum("tax_id_type", ["VKN", "TCKN"]);
export const sellerKindEnum = pgEnum("seller_kind", ["MANUFACTURER", "WHOLESALER"]);
export const verificationStatusEnum = pgEnum("verification_status", ["PENDING", "VERIFIED", "REJECTED"]);
export const verificationMethodEnum = pgEnum("verification_method", ["FIELD_VISIT", "VIDEO_CALL"]);
export const userRoleEnum = pgEnum("user_role", ["OWNER", "STAFF", "ADMIN"]);

export const organizations = pgTable(
  "organizations",
  {
    id: id(),
    type: orgTypeEnum("type").notNull(),
    legalName: text("legal_name").notNull(),
    taxIdType: taxIdTypeEnum("tax_id_type").notNull(),
    taxId: text("tax_id").notNull(),
    taxOffice: text("tax_office").notNull(),
    mersisNo: text("mersis_no"),
    city: text("city").notNull(),
    district: text("district"),
    address: text("address"),
    // Satıcıya özel
    sellerKind: sellerKindEnum("seller_kind"),
    manufacturerBadge: boolean("manufacturer_badge").notNull().default(false),
    iban: text("iban"),
    pspSubMerchantKey: text("psp_sub_merchant_key"),
    eInvoiceProvider: text("e_invoice_provider"), // Paraşüt, BizimHesap, QNB eFinans...
    completedOrderCount: integer("completed_order_count").notNull().default(0),
    /** Mağaza sayfası: tanıtım, kuruluş yılı, çalışan, kapasite, sertifikalar */
    profile: jsonb("profile").$type<{ about?: string; foundedYear?: number; employees?: string; capacity?: string; certificates?: string[]; mainProducts?: string[] }>(),
    /** Performans göstergeleri (yeterli veri oluşana kadar saha/ilk dönem değerleri): bps */
    responseRateBps: integer("response_rate_bps"),
    onTimeRateBps: integer("on_time_rate_bps"),
    avgResponseMinutes: integer("avg_response_minutes"),
    platformFeeRateOverride: integer("platform_fee_rate_override"), // bps; üyelik paketi ya da promosyon
    /** Satıcı üyelik paketi: BASLANGIC | GUMUS | ALTIN (bkz. shared/membership.ts) */
    membershipTier: text("membership_tier").notNull().default("BASLANGIC"),
    membershipPeriod: text("membership_period"), // MONTHLY | YEARLY
    membershipRenewsAt: timestamp("membership_renews_at", { withTimezone: true }),
    /** Kârlılık tablosu varsayımları (satıcı girer): aylık sabit gider, lojistik oranı, amortisman, vergi tipi */
    /** Üretim kabiliyeti (ConnectUs eşleştirmesi): aylık kapasite, MOQ, termin, sertifika kodları, teslim şehirleri… */
    capability: jsonb("capability").$type<Capability>(),
    financeSettings: jsonb("finance_settings").$type<{ monthlyOpex?: number; logisticsBps?: number; monthlyDepreciation?: number; taxType?: "SAHIS" | "LTD" }>(),
    // Doğrulama
    verificationStatus: verificationStatusEnum("verification_status").notNull().default("PENDING"),
    verificationMethod: verificationMethodEnum("verification_method"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    verifiedBy: uuid("verified_by"),
    rejectionReason: text("rejection_reason"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("org_tax_id_type_uq").on(t.taxId, t.type)],
);

export const users = pgTable("users", {
  id: id(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  fullName: text("full_name").notNull(),
  phone: text("phone"),
  role: userRoleEnum("role").notNull().default("OWNER"),
  kvkkConsentAt: timestamp("kvkk_consent_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

export const documentKindEnum = pgEnum("document_kind", [
  "VERGI_LEVHASI",
  "IMZA_SIRKULERI",
  "MERSIS",
  "TICARET_SICIL",
  "DUKKAN_FOTO",
]);

export const orgDocuments = pgTable("org_documents", {
  id: id(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id),
  kind: documentKindEnum("kind").notNull(),
  url: text("url").notNull(),
  createdAt: createdAt(),
});

// ───────────────────────── Catalog ─────────────────────────
export const packTypeEnum = pgEnum("pack_type", ["SERI", "KOLI"]);
export const productStatusEnum = pgEnum("product_status", ["DRAFT", "ACTIVE", "PASSIVE"]);

export const categories = pgTable("categories", {
  id: id(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  parentId: uuid("parent_id"),
  defaultVatRate: integer("default_vat_rate").notNull().default(1000),
  /** Vitrin gruplaması: Mobilya, Hırdavat */
  sector: text("sector").notNull().default("Mobilya"),
});

export const products = pgTable(
  "products",
  {
    id: id(),
    sellerOrgId: uuid("seller_org_id")
      .notNull()
      .references(() => organizations.id),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id),
    title: text("title").notNull(),
    description: text("description"),
    packType: packTypeEnum("pack_type").notNull(),
    piecesPerPack: integer("pieces_per_pack").notNull(),
    /** SERI için beden dağılımı: {"S":1,"M":2,"L":2,"XL":1} */
    assortment: jsonb("assortment").$type<Record<string, number>>(),
    moqPacks: integer("moq_packs").notNull(),
    vatRate: integer("vat_rate").notNull(),
    vatIncluded: boolean("vat_included").notNull().default(false),
    attributes: jsonb("attributes").$type<Record<string, string>>().notNull().default({}),
    /** Gümrük HS kodu (6 hane). Eşleştirmede ürün grubu filtresi buna bakar. */
    hs6: text("hs6"),
    images: jsonb("images").$type<string[]>().notNull().default([]),
    /** Özgür lisanslı görsellerde atıf (CC BY / CC BY-SA zorunluluğu) */
    imageCredit: jsonb("image_credit").$type<{ artist: string; license: string; page: string }>(),
    /** Fiyatlama birimi: adet, kg, litre, metre… Kademe fiyatı bu birim başınadır. */
    unit: text("unit").notNull().default("adet"),
    /** Paketin adı: seri, koli, kasa, çuval, teneke, paket, düzine… (boşsa paket tipinden türetilir) */
    packName: text("pack_name"),
    /** Numune: 1 paket/adet, escrow'lu; bedeli toplu siparişte düşülebilir */
    sampleAvailable: boolean("sample_available").notNull().default(false),
    samplePrice: integer("sample_price"),
    /** Tek adet / dropshipping: satıcı markasız ambalajla doğrudan son müşteriye gönderir */
    dropshipAvailable: boolean("dropship_available").notNull().default(false),
    /** Sevk taahhüdü (iş günü). Gecikmede alıcıya otomatik telafi (Söz verilen tarihte teslim) */
    leadTimeDays: integer("lead_time_days").notNull().default(2),
    /** Satıcının adet maliyeti (kuruş, KDV hariç). Yalnızca satıcı görür; kârlılık tablosunda SMM için */
    unitCost: integer("unit_cost"),
    status: productStatusEnum("status").notNull().default("ACTIVE"),
    /** Stok/fiyat tazeliği: 30 gün teyit edilmeyen ürün sıralamada düşer, 60 günde pasife alınır. */
    priceConfirmedAt: timestamp("price_confirmed_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("products_seller_idx").on(t.sellerOrgId), index("products_category_idx").on(t.categoryId)],
);

export const productVariants = pgTable("product_variants", {
  id: id(),
  productId: uuid("product_id")
    .notNull()
    .references(() => products.id, { onDelete: "cascade" }),
  color: text("color").notNull(),
  sku: text("sku"),
  stockPacks: integer("stock_packs").notNull().default(0),
});

export const priceTiers = pgTable("price_tiers", {
  id: id(),
  productId: uuid("product_id")
    .notNull()
    .references(() => products.id, { onDelete: "cascade" }),
  minPacks: integer("min_packs").notNull(),
  unitPrice: money("unit_price"),
});

// ───────────────────────── Trade: Checkout & Order ─────────────────────────
export const paymentMethodEnum = pgEnum("payment_method", ["CARD", "CARD_INSTALLMENT", "BANK_TRANSFER"]);
export const checkoutStatusEnum = pgEnum("checkout_status", ["PENDING", "PAID", "FAILED", "EXPIRED"]);
export const orderStatusEnum = pgEnum("order_status", [
  "PENDING_PAYMENT",
  "PAID_HELD",
  "SHIPPED",
  "DELIVERED",
  "DISPUTED",
  "COMPLETED",
  "CANCELLED",
]);

/** Tek ödeme işlemi; birden çok satıcının siparişini kapsayabilir. */
export const checkouts = pgTable("checkouts", {
  id: id(),
  buyerOrgId: uuid("buyer_org_id")
    .notNull()
    .references(() => organizations.id),
  method: paymentMethodEnum("method").notNull(),
  installments: integer("installments").notNull().default(1),
  goodsGross: money("goods_gross"),
  installmentFee: money("installment_fee"),
  total: money("total"),
  status: checkoutStatusEnum("status").notNull().default("PENDING"),
  pspPaymentId: text("psp_payment_id"),
  /** Havale/EFT için PSP'nin ürettiği alt üye işyeri havuz sanal IBAN'ı (Karar 10.1) */
  virtualIban: text("virtual_iban"),
  /** Vadeli alımda finansman ortağının karşıladığı kısım (kuruş). total = alıcının şimdi ödediği kısım */
  financed: money("financed"),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const orders = pgTable(
  "orders",
  {
    id: id(),
    orderNo: text("order_no").notNull().unique(),
    checkoutId: uuid("checkout_id")
      .notNull()
      .references(() => checkouts.id),
    buyerOrgId: uuid("buyer_org_id")
      .notNull()
      .references(() => organizations.id),
    sellerOrgId: uuid("seller_org_id")
      .notNull()
      .references(() => organizations.id),
    status: orderStatusEnum("status").notNull().default("PENDING_PAYMENT"),
    method: paymentMethodEnum("method").notNull(),
    net: money("net"),
    vat: money("vat"),
    gross: money("gross"),
    shippingAddress: jsonb("shipping_address").$type<{
      fullName: string;
      phone: string;
      city: string;
      district: string;
      line: string;
    }>(),
    /** Ambar / kendi aracı teslimatında alıcının satıcıya/ambar görevlisine verdiği kod */
    deliveryPin: text("delivery_pin").notNull(),
    acceptanceHours: integer("acceptance_hours"),
    invoiceEttn: text("invoice_ettn"),
    invoiceUrl: text("invoice_url"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    shippedAt: timestamp("shipped_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    autoAcceptAt: timestamp("auto_accept_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    createdAt: createdAt(),
  },
  (t) => [
    index("orders_buyer_idx").on(t.buyerOrgId),
    index("orders_seller_idx").on(t.sellerOrgId),
    index("orders_status_accept_idx").on(t.status, t.autoAcceptAt),
  ],
);

export const orderItems = pgTable("order_items", {
  id: id(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  productId: uuid("product_id")
    .notNull()
    .references(() => products.id),
  variantId: uuid("variant_id")
    .notNull()
    .references(() => productVariants.id),
  titleSnapshot: text("title_snapshot").notNull(),
  color: text("color").notNull(),
  packType: packTypeEnum("pack_type").notNull(),
  piecesPerPack: integer("pieces_per_pack").notNull(),
  assortment: jsonb("assortment").$type<Record<string, number>>(),
  packs: integer("packs").notNull(),
  pieces: integer("pieces").notNull(),
  unitPrice: money("unit_price"),
  vatRate: integer("vat_rate").notNull(),
  net: money("net"),
  vat: money("vat"),
  gross: money("gross"),
});

// ───────────────────────── Logistics ─────────────────────────
export const carrierModeEnum = pgEnum("carrier_mode", ["PARCEL", "AMBAR", "OWN_VEHICLE"]);

export const shipments = pgTable("shipments", {
  id: id(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id)
    .unique(),
  carrierCode: text("carrier_code").notNull(),
  mode: carrierModeEnum("mode").notNull(),
  platformContracted: boolean("platform_contracted").notNull().default(false),
  trackingNumber: text("tracking_number"),
  /** Ambar fişi fotoğrafı (Karar 9) */
  proofPhotoUrl: text("proof_photo_url"),
  /** Kargo API'sinden gelen tartı/desi bilgisi (Karar 17.1) */
  carrierWeightKg: text("carrier_weight_kg"),
  carrierDesi: text("carrier_desi"),
  shippedAt: timestamp("shipped_at", { withTimezone: true }).notNull().defaultNow(),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  deliveryEvidence: text("delivery_evidence"), // CARRIER_API | PIN | BUYER_CONFIRM
});

// ───────────────────────── Dispute ─────────────────────────
export const disputeReasonEnum = pgEnum("dispute_reason", ["MISSING", "WRONG_ITEM", "DEFECTIVE"]);
export const disputeStatusEnum = pgEnum("dispute_status", ["OPEN", "RESOLVED"]);

export const disputes = pgTable("disputes", {
  id: id(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id)
    .unique(),
  openedByUserId: uuid("opened_by_user_id")
    .notNull()
    .references(() => users.id),
  reason: disputeReasonEnum("reason").notNull(),
  description: text("description").notNull(),
  /** Kargo/çuval açılışında kesintisiz tek parça video (Karar 17.1) */
  unboxingVideoUrl: text("unboxing_video_url").notNull(),
  /** Bloke tutulan kısım (KDV dahil). Kalan tutar satıcıya serbest bırakılır (Karar 17.2) */
  claimedGross: money("claimed_gross"),
  status: disputeStatusEnum("status").notNull().default("OPEN"),
  refundGross: money("refund_gross"),
  resolutionNote: text("resolution_note"),
  resolvedBy: uuid("resolved_by"),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  createdAt: createdAt(),
});

// ───────────────────────── Vadeli alım ─────────────────────────
/**
 * Vadeli alım planı (checkout başına bir tane). Finansman ortağı vadeye alınan tutarı siparişte öder,
 * alıcı ortağa vade sonunda öder. Durumlar: PENDING (alıcının peşin kısmı bekleniyor), ACTIVE, OVERDUE,
 * COLLECTION (30+ gün gecikme, tahsilat ortakta), PAID, CLOSED (iade ile kapandı), CANCELLED.
 */
export const vadePlans = pgTable(
  "vade_plans",
  {
    id: id(),
    checkoutId: uuid("checkout_id")
      .notNull()
      .unique()
      .references(() => checkouts.id),
    buyerOrgId: uuid("buyer_org_id")
      .notNull()
      .references(() => organizations.id),
    status: text("status").notNull().default("PENDING"),
    termDays: integer("term_days").notNull(),
    /** Vadeye alınan anapara ve vade sonunda ödenecek vade farkı (kuruş) */
    financed: money("financed"),
    fee: money("fee"),
    /** İade/iptalle vadeli tutardan düşülen anapara */
    principalReduced: money("principal_reduced"),
    /** Anaparanın siparişlere dağılımı: iade yalnızca o siparişin vadeli kısmından düşer */
    allocations: jsonb("allocations").$type<Record<string, { financed: number; reduced: number }>>().notNull().default({}),
    monthlyRate: text("monthly_rate").notNull(),
    partner: text("partner").notNull(),
    partnerRef: text("partner_ref"),
    startAt: timestamp("start_at", { withTimezone: true }),
    dueDate: timestamp("due_date", { withTimezone: true }),
    /** Gönderilen hatırlatmalar: tür, zaman, metin */
    reminders: jsonb("reminders").$type<{ kind: string; at: string; text: string }[]>().notNull().default([]),
    repaymentRef: text("repayment_ref"),
    repaymentIban: text("repayment_iban"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    paidAmount: money("paid_amount"),
    feePaid: money("fee_paid"),
    lateFeePaid: money("late_fee_paid"),
    createdAt: createdAt(),
  },
  (t) => [index("vade_plans_buyer_idx").on(t.buyerOrgId), index("vade_plans_status_due_idx").on(t.status, t.dueDate)],
);

// ───────────────────────── Payment, Settlement, Ledger ─────────────────────────
export const settlements = pgTable("settlements", {
  id: id(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id),
  kind: text("kind").notNull(), // PARTIAL_RELEASE | FINAL_RELEASE
  goodsGross: money("goods_gross"),
  goodsNet: money("goods_net"),
  platformFee: money("platform_fee"),
  platformFeeVat: money("platform_fee_vat"),
  paymentFee: money("payment_fee"),
  stopaj: money("stopaj"),
  payout: money("payout"),
  pspReleaseRef: text("psp_release_ref"),
  createdAt: createdAt(),
});

export const refunds = pgTable("refunds", {
  id: id(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id),
  amount: money("amount"),
  reason: text("reason").notNull(),
  pspRefundRef: text("psp_refund_ref"),
  createdAt: createdAt(),
});

/**
 * Çift taraflı defter. Her txId için sum(debit) = sum(credit).
 * Hesaplar: PSP_ESCROW, SELLER_PAYABLE, BUYER_REFUND, PLATFORM_FEE_REVENUE,
 * PLATFORM_FEE_VAT_PAYABLE, STOPAJ_PAYABLE, PAYMENT_FEE, INSTALLMENT_FEE_PASSTHROUGH, BUYER_CLEARING
 */
export const ledgerEntries = pgTable(
  "ledger_entries",
  {
    id: id(),
    txId: uuid("tx_id").notNull(),
    account: text("account").notNull(),
    orgId: uuid("org_id"),
    orderId: uuid("order_id"),
    debit: money("debit"),
    credit: money("credit"),
    memo: text("memo").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("ledger_tx_idx").on(t.txId), index("ledger_order_idx").on(t.orderId)],
);

// ───────────────────────── Messaging ─────────────────────────
export const conversations = pgTable(
  "conversations",
  {
    id: id(),
    buyerOrgId: uuid("buyer_org_id")
      .notNull()
      .references(() => organizations.id),
    sellerOrgId: uuid("seller_org_id")
      .notNull()
      .references(() => organizations.id),
    productId: uuid("product_id").references(() => products.id),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("conversation_pair_uq").on(t.buyerOrgId, t.sellerOrgId)],
);

export const messages = pgTable("messages", {
  id: id(),
  conversationId: uuid("conversation_id")
    .notNull()
    .references(() => conversations.id, { onDelete: "cascade" }),
  senderUserId: uuid("sender_user_id")
    .notNull()
    .references(() => users.id),
  senderOrgId: uuid("sender_org_id")
    .notNull()
    .references(() => organizations.id),
  body: text("body").notNull(),
  /** Maskelenmemiş metin yalnızca risk ekibi içindir, istemcilere dönülmez. KVKK saklama politikasına tabi. */
  rawBody: text("raw_body").notNull(),
  leakageFindings: jsonb("leakage_findings").$type<string[]>().notNull().default([]),
  createdAt: createdAt(),
});

// ───────────────────────── Audit ─────────────────────────
export const auditLog = pgTable("audit_log", {
  id: id(),
  actorUserId: uuid("actor_user_id"),
  action: text("action").notNull(),
  entity: text("entity").notNull(),
  entityId: text("entity_id").notNull(),
  data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: createdAt(),
});

// ───────────────────────── AI: Retrieval ─────────────────────────
/** Ürün metin embedding'leri (anlamsal arama). Ölçek büyüdüğünde pgvector'a taşınır. */
export const productEmbeddings = pgTable("product_embeddings", {
  productId: uuid("product_id")
    .primaryKey()
    .references(() => products.id, { onDelete: "cascade" }),
  model: text("model").notNull(),
  contentHash: text("content_hash").notNull(),
  vector: jsonb("vector").$type<number[]>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** AI çağrılarının denetim izi: hangi özellik, hangi model, süre, başarı */
export const aiRuns = pgTable("ai_runs", {
  id: id(),
  feature: text("feature").notNull(), // LISTING_DRAFT | SOURCING_AGENT | REPLY_SUGGEST | LEAKAGE_CLASSIFY
  orgId: uuid("org_id"),
  model: text("model").notNull(),
  durationMs: integer("duration_ms").notNull(),
  ok: boolean("ok").notNull(),
  toolCalls: integer("tool_calls").notNull().default(0),
  error: text("error"),
  /** Şeffaflık: cevap veren sağlayıcı, token, tahmini maliyet, yedek model kullanıldı mı, kaynak (model|kural|mock) */
  provider: text("provider"),
  tokensIn: integer("tokens_in"),
  tokensOut: integer("tokens_out"),
  costUsd: real("cost_usd"),
  fallback: boolean("fallback").notNull().default(false),
  source: text("source").notNull().default("model"),
  input: text("input"),
  output: text("output"),
  createdAt: createdAt(),
});

/**
 * Değerlendirmeler: yalnızca TAMAMLANMIŞ siparişten sonra alıcı yazar (sipariş başına bir kez).
 * Kalite / hizmet / teslimat 1-5. Satıcı bir kez cevap yazabilir. order_id boş kayıtlar: platform öncesi taşınan geçmiş.
 */
export const reviews = pgTable(
  "reviews",
  {
    id: id(),
    orderId: uuid("order_id").unique().references(() => orders.id),
    buyerOrgId: uuid("buyer_org_id").notNull().references(() => organizations.id),
    sellerOrgId: uuid("seller_org_id").notNull().references(() => organizations.id),
    productId: uuid("product_id").references(() => products.id),
    ratingQuality: integer("rating_quality").notNull(),
    ratingService: integer("rating_service").notNull(),
    ratingDelivery: integer("rating_delivery").notNull(),
    comment: text("comment"),
    sellerReply: text("seller_reply"),
    sellerRepliedAt: timestamp("seller_replied_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("reviews_seller_idx").on(t.sellerOrgId), index("reviews_product_idx").on(t.productId)],
);

/** Teklif talebi (RFQ): alıcı bir kez yazar, ilgili sektördeki satıcılar teklif verir. */
export const rfqStatusEnum = pgEnum("rfq_status", ["OPEN", "AWARDED", "CLOSED"]);
export const rfqs = pgTable("rfqs", {
  id: id(),
  buyerOrgId: uuid("buyer_org_id").notNull().references(() => organizations.id),
  categoryId: uuid("category_id").references(() => categories.id),
  title: text("title").notNull(),
  description: text("description"),
  quantity: integer("quantity").notNull(),
  unit: text("unit").notNull().default("adet"),
  /** KDV hariç hedef birim fiyat, kuruş */
  targetUnitPrice: integer("target_unit_price"),
  deliveryCity: text("delivery_city"),
  neededBy: timestamp("needed_by", { withTimezone: true }),
  /** AI ile ayrıştırılan talep: HS kodu ve eşleştirme ayrıntıları (sertifika, periyot, termin) */
  hs6: text("hs6"),
  specs: jsonb("specs").$type<RfqSpecs>(),
  status: rfqStatusEnum("status").notNull().default("OPEN"),
  createdAt: createdAt(),
});

export const quoteStatusEnum = pgEnum("quote_status", ["SENT", "ACCEPTED", "REJECTED"]);
export const rfqQuotes = pgTable(
  "rfq_quotes",
  {
    id: id(),
    rfqId: uuid("rfq_id").notNull().references(() => rfqs.id),
    sellerOrgId: uuid("seller_org_id").notNull().references(() => organizations.id),
    productId: uuid("product_id").references(() => products.id),
    unitPrice: integer("unit_price").notNull(),
    leadTimeDays: integer("lead_time_days").notNull(),
    note: text("note"),
    status: quoteStatusEnum("status").notNull().default("SENT"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("rfq_quote_seller_uq").on(t.rfqId, t.sellerOrgId)],
);

// ───────────────────────── ConnectUs: HS kodları, AI belge kontrolü ─────────────────────────
/** Mobilya ve hırdavatta aranan belgeler. E1: düşük formaldehit emisyonu (levha/mobilya), FSC: sürdürülebilir ahşap. */
export type CertCode = "ISO_9001" | "CE" | "TSE" | "FSC" | "E1" | "ISO_14001" | "DIGER";

/** Üreticinin beyan ettiği kabiliyet. Boş alanlar ürün/profil verisinden türetilir (bkz. modules/match/load.ts). */
export interface Capability {
  aylik_kapasite?: number;
  moq?: number;
  termin_gun?: number;
  calisan_sayisi?: number;
  makine_parki?: string;
  sertifikalar?: CertCode[];
  ihracat_ulkeleri?: string[];
  teslim_sehirleri?: string[];
  reddedilen_isler?: string;
}

export interface RfqSpecs {
  period?: "tek_seferlik" | "aylik" | "yillik";
  certifications?: CertCode[];
  leadTimeDays?: number | null;
  detail?: string | null;
  /** Serbest metinle yazıldıysa orijinal metin */
  sourceText?: string | null;
  hsTitle?: string | null;
  /** model | kural */
  parsedBy?: string;
}

export const hsCodes = pgTable("hs_codes", {
  code: text("code").primaryKey(),
  title: text("title").notNull(),
  chapter: text("chapter").notNull(),
  keywords: jsonb("keywords").$type<string[]>().notNull().default([]),
});

/** Üreticinin yüklediği sertifika / kapasite raporu: AI çıkarımı + kodla verilen tutarlılık kararı */
export const orgAiDocuments = pgTable("org_ai_documents", {
  id: id(),
  orgId: uuid("org_id")
    .notNull()
    .references(() => organizations.id),
  fileName: text("file_name").notNull(),
  sha256: text("sha256").notNull(),
  docType: text("doc_type").notNull(),
  extract: jsonb("extract").$type<Record<string, unknown>>().notNull(),
  consistency: jsonb("consistency")
    .$type<{ verdict: string; passRate: number; rules: { key: string; label: string; status: string; detail: string }[]; forensics?: { software: string | null } | null }>()
    .notNull(),
  /** model | kayit (model yoksa demo belgesinin kayıtlı çıkarımı) */
  source: text("source").notNull().default("model"),
  createdAt: createdAt(),
});

// ───────────────────────── Satıcı karnesi: geçmiş ticari sohbetler ─────────────────────────
/**
 * Satıcı karnesinin (modules/karne) satıcıyı tanıdığı geçmiş: bir alıcı–satıcı pazarlığının mesajları + platformun bildiği olgular
 * (sipariş verildi mi, söz verilen/gerçekleşen teslim günü, iade). `synthetic=true` kayıtlar demo için simüle edilmiştir;
 * gerçek veriler mesajlaşma + sipariş tablolarından gece işiyle buraya özetlenir.
 */
export const tradeConversations = pgTable(
  "trade_conversations",
  {
    id: id(),
    externalId: text("external_id").notNull().unique(),
    sellerOrgId: uuid("seller_org_id").notNull().references(() => organizations.id),
    family: text("family").notNull(),
    categorySlug: text("category_slug").notNull(),
    productTitle: text("product_title").notNull(),
    buyerType: text("buyer_type").notNull(),
    buyerCity: text("buyer_city").notNull(),
    quantity: integer("quantity").notNull(),
    unitPrice: integer("unit_price").notNull(),
    messages: jsonb("messages").$type<{ from: "buyer" | "seller"; at: number; text: string }[]>().notNull(),
    outcome: text("outcome").notNull(), // COMPLETED | RETURNED | NO_DEAL
    reason: text("reason").notNull(),
    turningPoint: integer("turning_point").notNull(),
    facts: jsonb("facts").$type<{ ordered: boolean; promisedDays: number | null; deliveredDays: number | null; returned: boolean }>().notNull(),
    synthetic: boolean("synthetic").notNull().default(true),
    source: text("source").notNull().default("sablon"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("trade_conv_seller_idx").on(t.sellerOrgId)],
);

/**
 * KVKK / 6563 onay kayıtları. Yalnızca ekleme yapılır (silinmez, güncellenmez): her verme ve geri alma ayrı satırdır,
 * güncel durum kullanıcı + tür için en son satırdır. Böylece "ne zaman, hangi metin sürümüne, hangi kanaldan" ispatı korunur.
 */
export const consents = pgTable(
  "consents",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id),
    orgId: uuid("org_id").notNull().references(() => organizations.id),
    kind: text("kind").notNull(), // aydinlatma | uyelik | ai_yurtdisi | sohbet_analizi | ticari_ileti
    granted: boolean("granted").notNull(),
    version: text("version").notNull(),
    /** kayit | ayarlar | ai_istemi | tohum */
    channel: text("channel").notNull(),
    ip: text("ip"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("consents_user_kind_idx").on(t.userId, t.kind, t.createdAt), index("consents_org_kind_idx").on(t.orgId, t.kind)],
);
