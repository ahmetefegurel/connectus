"use client";

import type { ReactNode } from "react";
import { fmtDate, useLoad, VerificationBadge } from "@/components/dashboard";
import { ErrorBox } from "@/components/ui";

export interface Profile {
  user: { fullName: string; email: string; phone: string | null; role: string };
  org: {
    id: string;
    type: "BUYER" | "SELLER" | "PLATFORM";
    legalName: string;
    taxIdType: "VKN" | "TCKN";
    taxIdMasked: string;
    taxOffice: string;
    mersisNo: string | null;
    city: string;
    district: string | null;
    address: string | null;
    sellerKind: "MANUFACTURER" | "WHOLESALER" | null;
    manufacturerBadge: boolean;
    eInvoiceProvider: string | null;
    ibanMasked: string | null;
    hasPspAccount: boolean;
    completedOrderCount: number;
    verificationStatus: "PENDING" | "VERIFIED" | "REJECTED";
    verificationMethod: "FIELD_VISIT" | "VIDEO_CALL" | null;
    verifiedAt: string | null;
    rejectionReason: string | null;
    memberSince: string;
  };
}

const METHOD: Record<string, string> = { FIELD_VISIT: "Saha ziyareti", VIDEO_CALL: "Görüntülü görüşme" };
const ROLE: Record<string, string> = { OWNER: "Firma sahibi", STAFF: "Çalışan", ADMIN: "Yönetici" };

export function useProfile() {
  return useLoad<Profile>("/account/profile");
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <>
      <span className="subtle">{k}</span>
      <span>{v || "—"}</span>
    </>
  );
}

/** Firma kimlik kartı (vergi no maskeli) + doğrulama durumu */
export function OrgProfileCards({ profile, error }: { profile: Profile | null; error: string | null }) {
  if (error) return <ErrorBox error={error} />;
  if (!profile) return <div className="empty">Yükleniyor…</div>;
  const { org, user } = profile;
  return (
    <div className="grid-2" style={{ alignItems: "start" }}>
      <div className="card stack">
        <div className="row-between">
          <h3 style={{ margin: 0 }}>Firma kimliği</h3>
          <VerificationBadge status={org.verificationStatus} />
        </div>
        <div className="breakdown">
          <Row k="Ticari unvan" v={org.legalName} />
          <Row k={org.taxIdType === "VKN" ? "Vergi kimlik no (VKN)" : "TC kimlik no (şahıs şirketi)"} v={<span className="mono num">{org.taxIdMasked}</span>} />
          <Row k="Vergi dairesi" v={org.taxOffice} />
          <Row k="MERSİS no" v={org.mersisNo} />
          <Row k="İl / ilçe" v={[org.city, org.district].filter(Boolean).join(" / ")} />
          <Row k="Adres" v={org.address} />
          {org.type === "SELLER" && (
            <Row k="Satıcı tipi" v={org.sellerKind === "MANUFACTURER" ? (org.manufacturerBadge ? "Üretici · Fabrika rozetli" : "Üretici") : "Toptancı"} />
          )}
          <Row k="Üyelik başlangıcı" v={fmtDate(org.memberSince)} />
        </div>
        <p className="subtle">Unvan ve vergi bilgileri GİB kaydından gelir; değişiklik için destek ekibine vergi levhanızla başvurun.</p>
      </div>
      <div className="stack">
        <div className="card stack">
          <h3 style={{ margin: 0 }}>Doğrulama durumu</h3>
          {org.verificationStatus === "VERIFIED" && (
            <div className="alert alert-ok">
              Firmanız {fmtDate(org.verifiedAt)} tarihinde doğrulandı{org.verificationMethod ? ` (${METHOD[org.verificationMethod]})` : ""}.
            </div>
          )}
          {org.verificationStatus === "PENDING" && (
            <div className="alert alert-warn">
              Belgeleriniz inceleniyor. İstanbul’da saha ziyareti, diğer illerde görüntülü görüşme ile doğrulama yapılır.
            </div>
          )}
          {org.verificationStatus === "REJECTED" && (
            <div className="alert alert-error">Doğrulama reddedildi{org.rejectionReason ? `: ${org.rejectionReason}` : "."}</div>
          )}
          <div className="breakdown">
            <Row k="Vergi levhası kontrolü" v="GİB mükellef sorgusu" />
            {org.type === "SELLER" && <Row k="Ödeme alt hesabı" v={org.hasPspAccount ? "Açık" : "Açılmadı"} />}
            <Row k="Tamamlanan sipariş" v={<span className="num">{org.completedOrderCount}</span>} />
          </div>
        </div>
        <div className="card stack">
          <h3 style={{ margin: 0 }}>Hesap kullanıcısı</h3>
          <div className="breakdown">
            <Row k="Ad soyad" v={user.fullName} />
            <Row k="E-posta" v={user.email} />
            <Row k="Telefon" v={user.phone} />
            <Row k="Yetki" v={ROLE[user.role] ?? user.role} />
          </div>
        </div>
      </div>
    </div>
  );
}
