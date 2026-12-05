"use client";

import type { ReactNode } from "react";
import { fmtDate, Stars } from "@/components/dashboard";

export interface Review {
  id: string;
  orderId: string | null;
  orderNo: string | null;
  seller: { id: string; legalName: string } | null;
  buyer: { legalName: string; city: string } | null;
  verifiedPurchase?: boolean;
  product: { id: string; title: string } | null;
  ratingQuality: number;
  ratingService: number;
  ratingDelivery: number;
  rating: number;
  comment: string | null;
  sellerReply: string | null;
  sellerRepliedAt: string | null;
  createdAt: string;
}

export interface PendingReview {
  orderId: string;
  orderNo: string;
  seller: { id: string; legalName: string };
  completedAt: string | null;
  firstProduct: { id: string; title: string } | null;
}

export const RATING_LABELS = {
  ratingQuality: "Ürün kalitesi",
  ratingService: "Satıcı iletişimi",
  ratingDelivery: "Kargo ve teslimat",
} as const;

export function fmtRating(n: number) {
  return n.toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

export function ReviewCard({ r, who, children }: { r: Review; who: ReactNode; children?: ReactNode }) {
  return (
    <div className="card stack">
      <div className="row-between" style={{ alignItems: "flex-start" }}>
        <div>
          <div style={{ fontWeight: 600 }}>{who}</div>
          <div className="subtle">
            {[r.product?.title ?? "Sipariş", r.orderNo, fmtDate(r.createdAt)].filter(Boolean).join(" · ")}
            {r.verifiedPurchase && <span className="badge badge-ok" style={{ marginLeft: 8 }}>Doğrulanmış alım</span>}
          </div>
        </div>
        <div style={{ textAlign: "right" }}>
          <Stars value={r.rating} /> <strong className="num">{fmtRating(r.rating)}</strong>
        </div>
      </div>
      <div className="row subtle" style={{ flexWrap: "wrap", gap: 16 }}>
        {(Object.keys(RATING_LABELS) as (keyof typeof RATING_LABELS)[]).map((k) => (
          <span key={k}>
            {RATING_LABELS[k]}: <strong className="num" style={{ color: "var(--ink)" }}>{r[k]}</strong>/5
          </span>
        ))}
      </div>
      {r.comment && <p style={{ margin: 0 }}>{r.comment}</p>}
      {r.sellerReply && (
        <div className="alert alert-info">
          <div className="eyebrow" style={{ marginBottom: 4 }}>Satıcı yanıtı · {fmtDate(r.sellerRepliedAt)}</div>
          {r.sellerReply}
        </div>
      )}
      {children}
    </div>
  );
}
