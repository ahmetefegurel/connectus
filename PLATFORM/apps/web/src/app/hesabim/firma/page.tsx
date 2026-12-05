"use client";

import { PageHead } from "@/components/dashboard";
import { OrgProfileCards, useProfile } from "@/components/org-profile";

export default function BuyerCompany() {
  const { data, error } = useProfile();
  return (
    <div className="stack">
      <PageHead eyebrow="Hesabım · Hesap" title="Firma" accent="bilgileri" />
      <OrgProfileCards profile={data} error={error} />
    </div>
  );
}
