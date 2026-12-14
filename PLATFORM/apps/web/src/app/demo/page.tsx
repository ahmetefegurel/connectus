"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ErrorBox, packLabel } from "@/components/ui";
import { api, ApiError, errMsg } from "@/lib/api";
import { useAuth, useCart } from "@/lib/store";

type AccountKey = "alici" | "satici" | "aksesuar" | "atolye" | "gecikmis" | "yeni" | "operasyon";

interface DemoStatus {
  prepared: boolean;
  accounts: { key: AccountKey; email: string; name: string | null; exists: boolean }[];
  conversationId: string | null;
  cart: { productId: string; variantId: string; packs: number }[];
}

interface Step {
  account: AccountKey;
  role: string;
  title: string;
  show: string;
  say: string;
  target: (s: DemoStatus) => string | null;
  /** Demo verisi hazırlanmadan anlamlı değil */
  needsPrepared?: boolean;
  fillCart?: boolean;
  /** Sepetteki koli sayılarını çarp (limit farkını görünür kılmak için) */
  cartScale?: number;
}

const STEPS: Step[] = [
  {
    account: "alici",
    role: "Alıcı",
    title: "Sepet: risk ve vade",
    show: "İki satıcıdan ürün sepette hazır. Ödeme adımında güvenli ödeme ve “Bu siparişi vadeli öde” seçeneği görünür; vade farkı anında hesaplanır.",
    say: "Alıcı parayı satıcıya değil platforma öder; teslimatı onaylayana kadar para güvencede kalır.",
    target: () => "/sepet",
    fillCart: true,
  },
  {
    account: "alici",
    role: "Alıcı",
    title: "Vadeli alımlarım",
    show: "Biri zamanında kapanmış, biri 5 gün sonra dolacak iki vade. Erken ödeyince vade farkı düşer.",
    say: "Küçük işletme stoğu bugün alır, 30 gün sonra öder; satıcı parasını hemen alır.",
    target: () => "/hesabim/vadeler",
    needsPrepared: true,
  },
  {
    account: "yeni",
    role: "Yeni alıcı",
    title: "Kredi geçmişi yok, operatör var",
    show: "Usta Nalbur'un platformda hiç siparişi yok: limit 25.000 TL, sepetin kalanı peşin. Vadeli alım kartında rıza ver ve numarayı doğrula: operatör hattın 9 yıllık faturalı olduğunu ve sahibinin eşleştiğini söyler, limit 50.000 TL olur ve sepetin tamamı vadeye girer.",
    say: "Bankada dosyası olmayan atölyenin en uzun kaydı telefon hattıdır; operatör kişisel veri vermeden yalnızca evet/hayır der.",
    target: () => "/sepet",
    fillCart: true,
    cartScale: 2,
    needsPrepared: true,
  },
  {
    account: "alici",
    role: "Alıcı",
    title: "Satıcıyla sohbet",
    show: "Satıcı ödemeyi WhatsApp'a çekmeye çalışmış; numarası alıcıya gizli gitmiş. Yan panelde siparişin risk skoru var. Sen de bir numara yazıp gönderirsen uyarı çıkar.",
    say: "Platform dışına kayan sipariş hem alıcıyı korumasız bırakır hem de komisyonu kaçırır.",
    target: (s) => (s.conversationId ? `/mesajlar/${s.conversationId}` : "/mesajlar"),
  },
  {
    account: "gecikmis",
    role: "Gecikmiş alıcı",
    title: "Vadesi geçmiş borç",
    show: "Vadesi 11 gün geçmiş bir alım: gecikme faizi işliyor, hatırlatmalar gitmiş, yeni vadeli alım kapalı.",
    say: "Takip kendiliğinden çalışır; 30 günü geçen borç finansman ortağının tahsilatına devredilir.",
    target: () => "/hesabim/vadeler",
    needsPrepared: true,
  },
  {
    account: "aksesuar",
    role: "Satıcı",
    title: "Ele geçirilmiş hesap",
    show: "Ödeme hesabında IBAN'ı değiştirmeyi dene, örneğin TR32 0010 0099 9990 1234 5678 90. Hattın SIM'i 20 saat önce değiştiği için değişiklik durur.",
    say: "Dolandırıcı SIM'i kopyalayıp hesabı ele geçirse bile parayı kendi IBAN'ına çekemez.",
    target: () => "/satici/finans/hesap",
  },
  {
    account: "operasyon",
    role: "Operasyon",
    title: "Risk merkezi",
    show: "Genel bakışta açık siparişler riske göre sıralı; dikkat isteyen tutar ve nedeni tek bakışta.",
    say: "Ekip her siparişe bakmaz, yalnızca modelin öne çıkardıklarına bakar.",
    target: () => "/yonetim",
  },
  {
    account: "operasyon",
    role: "Operasyon",
    title: "Sahte belge",
    show: "Ümraniye Kilit'in CE belgesi yüksek riskli: numarası başka bir firmanın belgesiyle aynı, düzenleyen kuruluş tanınmıyor, dosya düzenlenmiş.",
    say: "Sahte belgeyle açılan satıcı hesabı onaydan önce yakalanır.",
    target: () => "/yonetim/belgeler",
  },
  {
    account: "operasyon",
    role: "Operasyon",
    title: "Operatör sinyalleri",
    show: "SIM'i yeni değişen ve hat sahibi firma yetkilisiyle uyuşmayan hatlar; az önce durdurulan IBAN değişikliği burada görünür. Bir satıcıda “Demo: arama yönlendir” de: doğrulama araması dolandırıcıya gidemez, IBAN değişikliği durur.",
    say: "Operatörün hat bilgisini B2B ödeme güvenliğine bağlıyoruz.",
    target: () => "/yonetim/operator",
  },
  {
    account: "operasyon",
    role: "Operasyon",
    title: "Vadeli alım portföyü",
    show: "Açık borç, vadesi geçen tutar ve zamanında ödeme oranı. “Takibi şimdi çalıştır” hatırlatmaları anında gönderir.",
    say: "Finansman ortağı riski görür, platform tahsilat sürecini yönetir.",
    target: () => "/yonetim/vade",
    needsPrepared: true,
  },
  {
    account: "operasyon",
    role: "Operasyon",
    title: "Telefon bildirimleri",
    show: "Satıcıya “ödeme emanette, kargoya ver”, alıcıya vade başlangıcı, vadeye 7 ve 1 gün kala ve gecikmede mesaj. Telefonu kayıtlı olmayan firma ayrıca listelenir.",
    say: "Atölye ustası panele girmese de hatırlatma cebine gelir; Turkcell profilinde kanal BiP.",
    target: () => "/yonetim/bildirimler",
    needsPrepared: true,
  },
  {
    account: "operasyon",
    role: "Operasyon",
    title: "Etki ölçümü",
    show: "Her korumanın bu kurulumda ne yaptığı, kendi kaydından sayılmış hâli ve pilotta ölçülecekler.",
    say: "Tahmini kazanç yazmıyoruz; neyin kanıtlandığını ve pilotta neyi ölçeceğimizi açıkça söylüyoruz.",
    target: () => "/yonetim/etki",
  },
];

interface ProductDetail {
  id: string;
  title: string;
  packType: string;
  assortment?: Record<string, number> | null;
  piecesPerPack: number;
  unit?: string | null;
  packName?: string | null;
  moqPacks: number;
  seller: { id: string; legalName: string };
  variants: { id: string; color: string }[];
}

export default function DemoPage() {
  const router = useRouter();
  const { setToken } = useAuth();
  const cart = useCart();
  const [status, setStatus] = useState<DemoStatus | null>(null);
  const [off, setOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    api<DemoStatus>("/dev/demo")
      .then(setStatus)
      .catch((e) => (e instanceof ApiError && e.status === 404 ? setOff(true) : setError(errMsg(e))));
  }, []);
  useEffect(load, [load]);

  async function prepare() {
    setBusy("prep");
    setError(null);
    setMsg(null);
    try {
      const r = await api<{ alreadyPrepared: boolean; plans: number }>("/dev/demo/hazirla", { method: "POST" });
      setMsg(r.alreadyPrepared ? "Demo verisi zaten hazırdı." : `Demo verisi hazır: ${r.plans} vadeli alım ve geçmişi oluşturuldu.`);
      load();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(null);
    }
  }

  async function fillCart(s: DemoStatus, scale = 1) {
    cart.clear();
    for (const c of s.cart) {
      const p = await api<ProductDetail>(`/products/${c.productId}`);
      const v = p.variants.find((x) => x.id === c.variantId);
      if (!v) continue;
      cart.setPacks(
        {
          variantId: v.id,
          packs: c.packs * scale,
          productId: p.id,
          title: p.title,
          color: v.color,
          sellerId: p.seller.id,
          sellerName: p.seller.legalName,
          packLabel: packLabel(p),
          moqPacks: p.moqPacks,
        },
        c.packs * scale,
      );
    }
  }

  async function go(i: number) {
    if (!status) return;
    const step = STEPS[i]!;
    setBusy(`step${i}`);
    setError(null);
    try {
      const r = await api<{ token: string }>("/dev/demo/giris", { method: "POST", body: { account: step.account } });
      await setToken(r.token);
      if (step.fillCart) await fillCart(status, step.cartScale ?? 1);
      const to = step.target(status);
      if (to) router.push(to);
    } catch (e) {
      setError(errMsg(e));
      setBusy(null);
    }
  }

  if (off)
    return (
      <div className="stack-lg" style={{ maxWidth: 760 }}>
        <h1>Jüri demosu</h1>
        <div className="alert alert-warn">Demo kapalı. Bu sayfa yalnızca API geliştirme modunda çalışırken açılır (ENABLE_DEV_ROUTES).</div>
      </div>
    );

  const name = (k: AccountKey) => status?.accounts.find((a) => a.key === k)?.name ?? null;

  return (
    <div className="stack-lg" style={{ maxWidth: 860 }}>
      <div className="stack">
        <span className="eyebrow">Yalnızca yerel demo</span>
        <h1>Jüri demosu</h1>
        <p className="subtle" style={{ margin: 0 }}>
          Önce demo verisini hazırla, sonra adımları sırayla aç. Her adım ilgili hesaba şifresiz geçer ve doğru ekranı açar; bu sayfaya dönüp sıradakine
          geçebilirsin.
        </p>
      </div>
      <ErrorBox error={error} />
      {msg && <div className="alert alert-ok">{msg}</div>}

      <div className="card row-between" style={{ flexWrap: "wrap" }}>
        <div>
          <strong>{status?.prepared ? "Demo verisi hazır" : "Demo verisi hazırlanmadı"}</strong>
          <div className="subtle" style={{ fontSize: 13.5 }}>
            Zamanında kapanmış, açık ve vadesi geçmiş üç vadeli alım, hatırlatma geçmişiyle birlikte oluşturulur. Bir kez çalışır.
          </div>
        </div>
        <button className="btn btn-primary" disabled={!status || status.prepared || busy === "prep"} onClick={prepare}>
          {busy === "prep" ? "Hazırlanıyor…" : status?.prepared ? "Hazır" : "Demo verisini hazırla"}
        </button>
      </div>

      {!status && !error && <div className="card empty">Yükleniyor…</div>}

      {status && (
        <ol className="demo-steps">
          {STEPS.map((s, i) => {
            const locked = (s.needsPrepared && !status.prepared) || !status.accounts.find((a) => a.key === s.account)?.exists;
            return (
              <li key={i} className="card demo-step">
                <span className="demo-step-no num">{i + 1}</span>
                <div className="stack" style={{ flex: 1, minWidth: 0 }}>
                  <div className="row-between" style={{ alignItems: "baseline", flexWrap: "wrap" }}>
                    <h2 style={{ fontSize: 18, margin: 0 }}>{s.title}</h2>
                    <span className="subtle" style={{ fontSize: 13 }}>
                      {s.role}
                      {name(s.account) ? ` · ${name(s.account)}` : ""}
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: 14.5 }}>{s.show}</p>
                  <p className="demo-say">“{s.say}”</p>
                  <div>
                    <button className="btn btn-ghost btn-sm" disabled={locked || !!busy} onClick={() => go(i)}>
                      {busy === `step${i}` ? "Açılıyor…" : locked ? "Önce demo verisini hazırla" : "Bu hesapla aç"}
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
