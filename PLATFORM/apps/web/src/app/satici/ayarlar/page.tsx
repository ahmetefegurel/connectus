"use client";

import Link from "next/link";
import { PageHead } from "@/components/dashboard";
import { OrgProfileCards, useProfile } from "@/components/org-profile";

export default function StoreSettings() {
  const { data, error } = useProfile();
  return (
    <div className="stack-lg">
      <PageHead eyebrow="Satıcı Merkezi · Mağaza" title="Mağaza" accent="ayarları">
        {data && <Link className="btn" href={`/magaza/${data.org.id}`}>Mağaza sayfamı görüntüle</Link>}
      </PageHead>
      <OrgProfileCards profile={data} error={error} />
      {data && (
        <div className="card stack">
          <h3 style={{ margin: 0 }}>Fatura ve ödeme</h3>
          <div className="breakdown">
            <span className="subtle">e-Fatura entegratörü</span>
            <span>{data.org.eInvoiceProvider ?? "Belirtilmedi"}</span>
            <span className="subtle">Hakediş IBAN’ı</span>
            <span className="mono num">{data.org.ibanMasked ?? "Kayıtlı değil"}</span>
          </div>
          <div><Link className="btn btn-sm" href="/satici/finans/hesap">Ödeme hesabını yönet</Link></div>
        </div>
      )}
    </div>
  );
}
