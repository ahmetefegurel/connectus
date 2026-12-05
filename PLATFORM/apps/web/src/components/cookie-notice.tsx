"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const KEY = "ag_cookie_ok";

/**
 * Çerez bilgilendirmesi. Site yalnızca oturum ve sepet için zorunlu tarayıcı depolaması kullanır; analitik ya da
 * reklam çerezi yoktur. Bu yüzden onay istenmez, yalnızca bilgi verilir ve kapatılınca bir daha gösterilmez.
 */
export function CookieNotice() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!localStorage.getItem(KEY)) setShow(true);
  }, []);
  if (!show) return null;
  return (
    <div className="cookie-bar" role="region" aria-label="Çerez bilgilendirmesi">
      <p>
        Oturumunuzu ve sepetinizi hatırlamak için yalnızca zorunlu tarayıcı depolaması kullanıyoruz. Reklam ya da analitik çerezi yok.{" "}
        <Link href="/yasal/cerez">Çerez Politikası</Link>
      </p>
      <button
        className="btn btn-sm"
        onClick={() => {
          localStorage.setItem(KEY, "1");
          setShow(false);
        }}
      >
        Anladım
      </button>
    </div>
  );
}
