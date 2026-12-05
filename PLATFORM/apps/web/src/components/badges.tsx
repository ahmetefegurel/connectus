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
  look: Look;
}

type Shape = "circle" | "octagon" | "gear" | "square" | "scallop" | "rosette" | "burst" | "hex" | "hexPoint";
type Motif = "none" | "rays" | "rings" | "layers" | "grain" | "ticks" | "track" | "shelves";
/** Her damganın kendine özgü görünüşü: şekil, renk, iç desen */
interface Look {
  shape: Shape;
  from: string;
  to: string;
  /** Ortadaki disk */
  core: string;
  /** İkon ve desen rengi */
  accent: string;
  /** Çevre yazısı */
  text: string;
  motif: Motif;
}
const L = (shape: Shape, from: string, to: string, core: string, accent: string, text: string, motif: Motif = "none"): Look => ({ shape, from, to, core, accent, text, motif });
const LOOKS: Record<string, Look> = {
  saha: L("octagon", "#5866c4", "#1f2558", "#141836", "#f6d27a", "#e6e9ff", "rays"),
  fabrika: L("gear", "#d1683a", "#5a2412", "#2a100a", "#ffb07a", "#ffe6d6"),
  cinar: L("circle", "#b98448", "#4a2c14", "#2e1b0c", "#f2d3a0", "#fff0d8", "rings"),
  e1: L("square", "#7fcf7a", "#1e6b3a", "#0e3a20", "#d4ffcc", "#f0fff0", "layers"),
  fsc: L("scallop", "#3f9a6e", "#0f3a2a", "#0a2a1e", "#b9f0d2", "#e6fff2", "grain"),
  iso: L("rosette", "#c2405c", "#4b0f20", "#2e0914", "#ffd0da", "#ffe8ee"),
  sevk: L("circle", "#2aa3b8", "#0b3a4a", "#072a36", "#a8f2ff", "#e2fbff", "track"),
  tez: L("circle", "#6b7dff", "#2414a0", "#140b5e", "#ffe66b", "#eef0ff", "ticks"),
  usta: L("burst", "#ffd86b", "#b8780f", "#3a2506", "#ffe9a8", "#3a2506"),
  zemin: L("hex", "#8a9bb2", "#2b3546", "#1a212d", "#e8eef7", "#f2f6fb"),
  yol: L("hexPoint", "#ee8a3c", "#8a3410", "#3e1606", "#ffd2a8", "#fff1e6", "track"),
  raf: L("square", "#9a5fb5", "#3a1c4c", "#24112f", "#f0d4ff", "#f8ecff", "shelves"),
};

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
  const list: Omit<Badge, "look">[] = [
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
  return list.map((b) => ({ ...b, look: LOOKS[b.id]! }));
}

/** Şeklin dış çizgisi (100×100 kutu, merkez 50,50) */
function shapePath(shape: Shape, R = 47): string {
  const pts: [number, number][] = [];
  const P = (r: number, t: number) => pts.push([50 + r * Math.cos(t), 50 + r * Math.sin(t)]);
  const poly = () => "M" + pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join("L") + "Z";
  switch (shape) {
    case "octagon":
      for (let i = 0; i < 8; i++) P(R + 1, (Math.PI / 4) * i + Math.PI / 8);
      return poly();
    case "hex":
      for (let i = 0; i < 6; i++) P(R + 2, (Math.PI / 3) * i);
      return poly();
    case "hexPoint":
      for (let i = 0; i < 6; i++) P(R + 2, (Math.PI / 3) * i + Math.PI / 6);
      return poly();
    case "gear": {
      const n = 14;
      for (let i = 0; i < n; i++) {
        const t = (2 * Math.PI * i) / n;
        const w = Math.PI / n;
        P(R - 5, t - w * 0.62);
        P(R + 1, t - w * 0.34);
        P(R + 1, t + w * 0.34);
        P(R - 5, t + w * 0.62);
      }
      return poly();
    }
    case "burst":
      for (let i = 0; i < 48; i++) P(i % 2 ? R - 5 : R + 1, (Math.PI * i) / 24);
      return poly();
    case "scallop":
    case "rosette": {
      const n = shape === "scallop" ? 10 : 18;
      const d = shape === "scallop" ? 5 : 3.2;
      for (let i = 0; i < 360; i++) {
        const t = (2 * Math.PI * i) / 360;
        P(R - d + d * Math.abs(Math.cos((n * t) / 2)), t);
      }
      return poly();
    }
    case "square":
      return "M18,4H82A14,14 0 0 1 96,18V82A14,14 0 0 1 82,96H18A14,14 0 0 1 4,82V18A14,14 0 0 1 18,4Z";
    default:
      return `M${50 - R},50a${R},${R} 0 1,0 ${2 * R},0a${R},${R} 0 1,0 ${-2 * R},0Z`;
  }
}

/** Ortadaki diskin deseni */
function MotifArt({ motif, color, clip }: { motif: Motif; color: string; clip: string }) {
  const st = { stroke: color, fill: "none", opacity: 0.32 } as const;
  switch (motif) {
    case "rings":
      return <g clipPath={`url(#${clip})`} style={st} strokeWidth={1}>{[5, 9.5, 14, 18.5, 23].map((r) => <circle key={r} cx={50.6} cy={49.4} r={r} />)}</g>;
    case "layers":
      return <g clipPath={`url(#${clip})`} style={st} strokeWidth={1.4}>{[28, 33, 38, 43, 57, 62, 67, 72].map((y) => <line key={y} x1={20} x2={80} y1={y} y2={y} />)}</g>;
    case "shelves":
      return <g clipPath={`url(#${clip})`} style={{ ...st, opacity: 0.4 }} strokeWidth={2}>{[33, 67].map((y) => <line key={y} x1={20} x2={80} y1={y} y2={y} />)}</g>;
    case "grain":
      return (
        <g clipPath={`url(#${clip})`} style={st} strokeWidth={1}>
          {[30, 36, 42, 58, 64, 70].map((y, i) => <path key={y} d={`M20,${y} C35,${y - 4 + i} 45,${y + 5} 60,${y} S75,${y - 3} 82,${y + 1}`} />)}
        </g>
      );
    case "rays":
      return <g clipPath={`url(#${clip})`} style={st} strokeWidth={1.1}>{Array.from({ length: 16 }, (_, i) => { const t = (Math.PI * i) / 8; return <line key={i} x1={50 + 15 * Math.cos(t)} y1={50 + 15 * Math.sin(t)} x2={50 + 27 * Math.cos(t)} y2={50 + 27 * Math.sin(t)} />; })}</g>;
    case "ticks":
      return <g style={{ ...st, opacity: 0.75 }} strokeWidth={1.6} strokeLinecap="round">{Array.from({ length: 12 }, (_, i) => { const t = (Math.PI * i) / 6; const r1 = i % 3 ? 23.5 : 21; return <line key={i} x1={50 + r1 * Math.cos(t)} y1={50 + r1 * Math.sin(t)} x2={50 + 25.5 * Math.cos(t)} y2={50 + 25.5 * Math.sin(t)} />; })}</g>;
    case "track":
      return <circle cx={50} cy={50} r={24} style={{ ...st, opacity: 0.6 }} strokeWidth={1.4} strokeDasharray="4 3" />;
    default:
      return null;
  }
}

/** Mühür: kendine özgü şekil, renk ve desen; çevresinde dönen yazı. Kazanılmamışsa kesik çizgi ve ilerleme yayı. */
export function Seal({ badge, size = 88, tilt = 0 }: { badge: Badge; size?: number; tilt?: number }) {
  const uid = useId().replace(/:/g, "");
  const lk = badge.look;
  const on = badge.earned;
  const ringText = `${badge.ring} · AL GÖTÜR · `;
  const p = badge.progress ? Math.max(0, Math.min(1, badge.progress.cur / badge.progress.target)) : 0;
  const C = 2 * Math.PI * 49;
  const outline = shapePath(lk.shape);
  return (
    <span className={`seal${on ? " on" : ""}`} style={{ width: size, height: size, transform: on && tilt ? `rotate(${tilt}deg)` : undefined }} aria-hidden>
      <svg viewBox="0 0 100 100" width={size} height={size}>
        <defs>
          <path id={`r${uid}`} d="M50,50 m-35,0 a35,35 0 1,1 70,0 a35,35 0 1,1 -70,0" />
          <linearGradient id={`g${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={lk.from} />
            <stop offset="100%" stopColor={lk.to} />
          </linearGradient>
          <radialGradient id={`h${uid}`} cx="30%" cy="22%" r="70%">
            <stop offset="0%" stopColor="#fff" stopOpacity="0.38" />
            <stop offset="60%" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          <clipPath id={`c${uid}`}>
            <circle cx="50" cy="50" r="26.5" />
          </clipPath>
        </defs>
        <path d={outline} className="seal-face" style={on ? { fill: `url(#g${uid})` } : { stroke: lk.from }} />
        {on && <path d={outline} style={{ fill: `url(#h${uid})` }} />}
        <path d={shapePath(lk.shape, 41.5)} className="seal-teeth" style={on ? { stroke: lk.text, opacity: 0.35 } : undefined} />
        <circle cx="50" cy="50" r="27" className="seal-inner" style={on ? { fill: lk.core, stroke: lk.accent, strokeOpacity: 0.55 } : undefined} />
        {on && <MotifArt motif={lk.motif} color={lk.accent} clip={`c${uid}`} />}
        <text className="seal-ring" style={on ? { fill: lk.text } : undefined}>
          <textPath href={`#r${uid}`} textLength={2 * Math.PI * 35 - 2} lengthAdjust="spacing">
            {ringText}
          </textPath>
        </text>
        {!on && p > 0 && <circle cx="50" cy="50" r="49" className="seal-progress" strokeDasharray={`${p * C} ${C}`} transform="rotate(-90 50 50)" />}
      </svg>
      <span className="seal-ico" style={on ? { color: lk.accent } : undefined}>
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
