"use client";

import Link from "next/link";
import { useId } from "react";
import { Icon, type IconName } from "@/components/icons";

/**
 * Al Götür damgaları: mobilya ve hırdavata özgü, kazanılan rozetler.
 * Hepsi satıcının herkese açık profilinden ve güven skorundan hesaplanır (sunucuya yeni alan gerekmez).
 */
export interface BadgeSource {
  verificationMethod: string | null;
  manufacturerBadge: boolean;
  profile: { foundedYear?: number };
  stats: {
    reviewCount: number;
    ratingAvg: number | null;
    completedOrderCount: number;
    productCount: number;
    onTimeRate: number | null;
    avgResponseMinutes: number | null;
  };
}
export interface BadgeTrust {
  score: number;
  verifiedDocs: string[];
  declaredCerts?: string[];
}

export interface Badge {
  id: string;
  name: string;
  /** Mührün çevresinde dönen yazı */
  ring: string;
  icon: IconName;
  /** Nasıl kazanılır / neden verildi */
  how: string;
  earned: boolean;
  progress?: { cur: number; target: number; unit: string };
  action?: { label: string; href: string };
}

const PROFILE = "/satici/profil-ai";

export function computeBadges(src: BadgeSource, trust: BadgeTrust | null): Badge[] {
  const st = src.stats;
  const docs = new Set(trust?.verifiedDocs ?? []);
  const declared = new Set(trust?.declaredCerts ?? []);
  const years = src.profile.foundedYear ? new Date().getFullYear() - src.profile.foundedYear : 0;
  const doc = (code: string, label: string) =>
    docs.has(code)
      ? `${label} belgesi AI kontrolünden geçti`
      : declared.has(code)
        ? `${label} beyan ettin; belgeyi yüklersen damga gelir`
        : `${label} belgesini yükle, AI kontrolünden geçsin`;
  const list: Badge[] = [
    {
      id: "saha",
      name: "Atölyesi görüldü",
      ring: "YERİNDE GÖRÜLDÜ",
      icon: "eye",
      how: "Al Götür ekibi atölyeyi yerinde gördü",
      earned: src.verificationMethod === "FIELD_VISIT",
      action: { label: "Saha ziyareti iste", href: PROFILE },
    },
    {
      id: "fabrika",
      name: "Fabrika çıkışı",
      ring: "ARACISIZ ÜRETİCİ",
      icon: "factory",
      how: "Ara toptancı yok, ürünü kendisi üretiyor",
      earned: src.manufacturerBadge,
      action: { label: "Üretim bilgilerini tamamla", href: PROFILE },
    },
    {
      id: "cinar",
      name: "Çınar",
      ring: "YİRMİ YILDIR TEZGÂHTA",
      icon: "rings",
      how: "20 yılı aşkın üretim geçmişi",
      earned: years >= 20,
      progress: { cur: years, target: 20, unit: "yıl" },
    },
    {
      id: "e1",
      name: "Temiz levha",
      ring: "E1 · DÜŞÜK FORMALDEHİT",
      icon: "leaf",
      how: doc("E1", "E1 emisyon"),
      earned: docs.has("E1"),
      action: { label: "E1 belgeni yükle", href: PROFILE },
    },
    {
      id: "fsc",
      name: "Kütüğü belli",
      ring: "FSC · İZLENEBİLİR AHŞAP",
      icon: "tree",
      how: doc("FSC", "FSC"),
      earned: docs.has("FSC"),
      action: { label: "FSC belgeni yükle", href: PROFILE },
    },
    {
      id: "iso",
      name: "Kalite defteri",
      ring: "ISO 9001 · KAYITLI ÜRETİM",
      icon: "book",
      how: doc("ISO_9001", "ISO 9001"),
      earned: docs.has("ISO_9001"),
      action: { label: "ISO 9001 belgeni yükle", href: PROFILE },
    },
    {
      id: "sevk",
      name: "Sözünde sevk",
      ring: "SÖZ VERDİĞİ GÜN KARGODA",
      icon: "truck",
      how: "Siparişlerin en az %95'i söz verilen sürede kargoda",
      earned: (st.onTimeRate ?? 0) >= 95,
      progress: { cur: Math.round(st.onTimeRate ?? 0), target: 95, unit: "%" },
    },
    {
      id: "tez",
      name: "Tez cevap",
      ring: "YARIM SAATTE DÖNER",
      icon: "clock",
      how: "Alıcı mesajlarına ortalama 30 dakikada yanıt",
      earned: st.avgResponseMinutes != null && st.avgResponseMinutes <= 30,
      action: { label: "Mesajlara bak", href: "/mesajlar" },
    },
    {
      id: "usta",
      name: "Usta eli",
      ring: "4,5 ÜSTÜ · BEŞ ALICI ONAYI",
      icon: "hand",
      how: "En az 5 değerlendirmede 4,5 ve üstü puan",
      earned: (st.ratingAvg ?? 0) >= 4.5 && st.reviewCount >= 5,
      progress: { cur: st.reviewCount, target: 5, unit: "değerlendirme" },
    },
    {
      id: "zemin",
      name: "Sağlam zemin",
      ring: "GÜVEN SKORU 90 ÜSTÜ",
      icon: "shield",
      how: "Kimlik, belge ve profil tutarlılığından gelen güven skoru 90 ve üstü",
      earned: (trust?.score ?? 0) >= 90,
      progress: { cur: trust?.score ?? 0, target: 90, unit: "puan" },
      action: { label: "Belgelerini tamamla", href: PROFILE },
    },
    {
      id: "yol",
      name: "Yol bilir",
      ring: "ELLİ TESLİMAT TAMAM",
      icon: "route",
      how: "50 siparişi sorunsuz teslim etmiş",
      earned: st.completedOrderCount >= 50,
      progress: { cur: st.completedOrderCount, target: 50, unit: "sipariş" },
      action: { label: "Alıcı taleplerine teklif ver", href: "/satici/teklifler" },
    },
    {
      id: "raf",
      name: "Dolu raf",
      ring: "ELLİ ÜRÜN VİTRİNDE",
      icon: "shelf",
      how: "Mağazada en az 50 aktif ürün",
      earned: st.productCount >= 50,
      progress: { cur: st.productCount, target: 50, unit: "ürün" },
      action: { label: "Katalog aktar", href: "/satici/urun-ekle?yol=katalog" },
    },
  ];
  return list;
}

/** Mühür: çevresinde dönen yazı, ortada ikon. Kazanılmamışsa kesik çizgi ve ilerleme yayı. */
export function Seal({ badge, size = 88, tilt = 0 }: { badge: Badge; size?: number; tilt?: number }) {
  const uid = useId().replace(/:/g, "");
  const ringText = `${badge.ring} · AL GÖTÜR · `;
  const p = badge.progress ? Math.max(0, Math.min(1, badge.progress.cur / badge.progress.target)) : 0;
  const C = 2 * Math.PI * 46;
  return (
    <span className={`seal${badge.earned ? " on" : ""}`} style={{ width: size, height: size, transform: badge.earned && tilt ? `rotate(${tilt}deg)` : undefined }} aria-hidden>
      <svg viewBox="0 0 100 100" width={size} height={size}>
        <defs>
          <path id={`r${uid}`} d="M50,50 m-35,0 a35,35 0 1,1 70,0 a35,35 0 1,1 -70,0" />
          <radialGradient id={`g${uid}`} cx="35%" cy="30%" r="80%">
            <stop offset="0%" stopColor="#d38d5c" />
            <stop offset="55%" stopColor="#a45630" />
            <stop offset="100%" stopColor="#5d2e1c" />
          </radialGradient>
        </defs>
        <circle cx="50" cy="50" r="46" className="seal-face" style={badge.earned ? { fill: `url(#g${uid})` } : undefined} />
        <circle cx="50" cy="50" r="42.5" className="seal-teeth" />
        <circle cx="50" cy="50" r="27" className="seal-inner" />
        <text className="seal-ring">
          <textPath href={`#r${uid}`} textLength={2 * Math.PI * 35 - 2} lengthAdjust="spacing">
            {ringText}
          </textPath>
        </text>
        {!badge.earned && p > 0 && (
          <circle cx="50" cy="50" r="46" className="seal-progress" strokeDasharray={`${p * C} ${C}`} transform="rotate(-90 50 50)" />
        )}
      </svg>
      <span className="seal-ico">
        <Icon name={badge.icon} size={Math.round(size * 0.27)} />
      </span>
    </span>
  );
}

const TILTS = [-7, 5, -3, 8, -5, 3];

function progressText(b: Badge) {
  if (!b.progress) return null;
  const { cur, target, unit } = b.progress;
  return unit === "%" ? `%${cur} / %${target}` : `${cur.toLocaleString("tr-TR")} / ${target} ${unit}`;
}

/** Satıcının kendi profili: kazandıkları ve alabilecekleri, nasıl alacağıyla */
export function BadgeBoard({ badges }: { badges: Badge[] }) {
  const won = badges.filter((b) => b.earned);
  const next = badges.filter((b) => !b.earned);
  return (
    <section className="card stack badge-board" aria-label="Rozetlerim">
      <div className="row-between" style={{ flexWrap: "wrap", alignItems: "flex-end" }}>
        <div>
          <div className="eyebrow">Al Götür damgaları</div>
          <h3 style={{ margin: "4px 0 0" }}>Rozetlerim</h3>
        </div>
        <span className="badge-count">
          <strong className="num">{won.length}</strong> / {badges.length} damga
        </span>
      </div>
      <p className="subtle" style={{ margin: 0 }}>
        Damgalar mağaza sayfanda alıcılara görünür ve aramada öne çıkarır. Her biri gerçek bir veriye bağlı: belge, sevk süresi, yanıt hızı, alıcı puanı.
      </p>

      <div className="badge-sub">Kazandıkların</div>
      {won.length === 0 ? (
        <p className="subtle">Henüz damgan yok. Aşağıdakilerden biriyle başla.</p>
      ) : (
        <div className="badge-grid">
          {won.map((b, i) => (
            <div className="badge-item" key={b.id}>
              <Seal badge={b} tilt={TILTS[i % TILTS.length]} />
              <strong>{b.name}</strong>
              <span>{b.how}</span>
            </div>
          ))}
        </div>
      )}

      {next.length > 0 && (
        <>
          <div className="badge-sub">Alabileceklerin</div>
          <div className="badge-grid">
            {next.map((b) => (
              <div className="badge-item locked" key={b.id}>
                <Seal badge={b} />
                <strong>{b.name}</strong>
                <span>{b.how}</span>
                {b.progress && <span className="badge-prog num">{progressText(b)}</span>}
                {b.action && (
                  <Link href={b.action.href} className="badge-act">
                    {b.action.label} <Icon name="chevron" size={12} />
                  </Link>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

/** Mağaza sayfası: yalnızca kazanılanlar, mühür dizisi */
export function BadgeStrip({ badges }: { badges: Badge[] }) {
  const won = badges.filter((b) => b.earned);
  if (won.length === 0) return null;
  return (
    <section className="badge-strip" aria-label="Damgalar">
      <div className="badge-strip-head">
        <div className="eyebrow">Al Götür damgaları</div>
        <strong>Bu atölyenin damgaları</strong>
        <span className="subtle">Her damga belge, sevk ya da alıcı puanı gibi doğrulanmış bir veriden gelir.</span>
      </div>
      <div className="badge-strip-row">
        {won.map((b, i) => (
          <div className="badge-item" key={b.id} title={b.how}>
            <Seal badge={b} size={78} tilt={TILTS[i % TILTS.length]} />
            <strong>{b.name}</strong>
            <span>{b.how}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
