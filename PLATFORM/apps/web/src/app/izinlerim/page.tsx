"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "@/lib/store";

/** Rolden bağımsız kısa yol: alıcıyı Firmam, satıcıyı Satıcı Merkezi içindeki Gizlilik ve izinler ekranına götürür */
export default function MyConsentsRedirect() {
  const { me, loading } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (!me) return;
    router.replace(me.org.type === "SELLER" ? "/satici/izinler" : "/hesabim/izinler");
  }, [me, router]);
  if (loading || me) return <div className="empty">Yükleniyor…</div>;
  return (
    <div className="card empty stack" style={{ maxWidth: 520, margin: "40px auto" }}>
      <p>İzinlerinizi görmek için giriş yapın.</p>
      <div>
        <Link className="btn btn-primary" href="/giris">
          Giriş yap
        </Link>
      </div>
    </div>
  );
}
