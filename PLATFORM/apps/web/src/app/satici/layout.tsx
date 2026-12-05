"use client";

import type { ReactNode } from "react";
import { DashboardShell, useLoad, type DashGroup } from "@/components/dashboard";
import { RequireRole } from "@/components/ui";
import { useAuth } from "@/lib/store";
import "../dashboard.css";

interface Counts {
  actions: { invoiceNeeded: number; shipNeeded: number; disputes: number };
  lowStock: unknown[];
}

function SellerShell({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const { data } = useLoad<Counts>("/dashboard/seller/stats");
  const orderCount = data ? data.actions.shipNeeded + data.actions.disputes : 0;
  const groups: DashGroup[] = [
    {
      label: "Satış",
      items: [
        { href: "/satici", label: "Genel Bakış", exact: true },
        { href: "/satici/siparisler", label: "Siparişler", count: orderCount },
        { href: "/satici/teklifler", label: "Teklif Talepleri" },
      ],
    },
    {
      label: "AI",
      items: [
        { href: "/satici/ai", label: "AI Asistan" },
        { href: "/satici/profil-ai", label: "Profil ve Belgeler" },
      ],
    },
    {
      label: "Katalog",
      items: [
        { href: "/satici/urunler", label: "Ürünlerim", count: data?.lowStock.length },
        { href: "/satici/urun-ekle", label: "Yeni Ürün (AI)" },
        { href: "/satici/katalog-aktar", label: "Katalog Aktar" },
      ],
    },
    {
      label: "Finans",
      items: [
        { href: "/satici/finans", label: "Bakiye ve Hakediş", exact: true },
        { href: "/satici/finans/karlilik", label: "Kârlılık ve Vergi" },
        { href: "/satici/finans/islemler", label: "İşlem Geçmişi" },
        { href: "/satici/finans/hesap", label: "Ödeme Hesabı" },
      ],
    },
    {
      label: "Müşteri",
      items: [
        { href: "/mesajlar", label: "Mesajlar", external: true },
        { href: "/satici/degerlendirmeler", label: "Değerlendirmeler" },
      ],
    },
    {
      label: "Mağaza",
      items: [
        { href: "/satici/uyelik", label: "Üyelik Paketim" },
        { href: "/satici/analiz", label: "Analiz" },
        ...(me ? [{ href: `/magaza/${me.org.id}`, label: "Mağaza sayfam", external: true }] : []),
        { href: "/satici/ayarlar", label: "Mağaza Ayarları" },
      ],
    },
  ];
  return (
    <DashboardShell title="Satıcı Merkezi" groups={groups}>
      {children}
    </DashboardShell>
  );
}

export default function SellerCenterLayout({ children }: { children: ReactNode }) {
  return (
    <RequireRole roles={["SELLER"]}>
      <SellerShell>{children}</SellerShell>
    </RequireRole>
  );
}
