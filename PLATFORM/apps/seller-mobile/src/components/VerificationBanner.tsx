import { useAuth } from "@/src/lib/auth";
import { Notice } from "./ui";

/** Satıcı hesabı saha/görüntülü doğrulama beklerken gösterilir (API: org.verificationStatus) */
export function VerificationBanner() {
  const { me } = useAuth();
  if (me?.org.verificationStatus !== "PENDING") return null;
  return <Notice kind="warning">Hesabınız doğrulama bekliyor — saha ekibimiz sizinle iletişime geçecek</Notice>;
}
