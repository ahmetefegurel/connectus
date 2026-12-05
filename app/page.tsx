import Link from "next/link";
import { Shell } from "@/components/shell";

const ROLES = [
  {
    href: "/uretici/ai",
    title: "Üretici",
    who: "Ayşe · Bursa Limonlu Örme",
    text: "AI Mod: uygun talepleri bul, güven skorunu yükselt, doğru teklifi ver. Profil ve belgeler bir tık ötede.",
    ready: true,
  },
  {
    href: "/alici/ai",
    title: "Alıcı",
    who: "Kerem · Kuzey Basic Giyim",
    text: "AI Mod: tek cümleyle üretici bul, karşılaştır, denetle ve teklif iste.",
    ready: true,
  },
  {
    href: "/operator",
    title: "Operatör",
    who: "ConnectUs ekibi",
    text: "AI kontrolünden geçen belgeleri incele, onayla ya da reddet.",
    ready: false,
  },
];

export default function Home() {
  return (
    <Shell>
      <p className="text-sm font-medium text-neutral-600">A3: Economy &amp; Productivity</p>
      <h1 className="mt-2 text-4xl font-semibold tracking-tight">ConnectUs</h1>
      <p className="mt-3 max-w-2xl text-lg text-neutral-600">
        Tekstil üreticisi kendini bir kez anlatır ve kanıtlar; alıcı doğrulanmış üreticiyi tek cümleyle bulur.
      </p>

      <h2 className="mt-12 text-sm font-medium uppercase tracking-wide text-neutral-600">Demo rolünü seç</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        {ROLES.map((r) =>
          r.ready ? (
            <Link
              key={r.href}
              href={r.href}
              className="group rounded-xl border border-neutral-200 bg-white p-5 transition hover:border-neutral-900 hover:shadow-sm"
            >
              <RoleBody {...r} />
              <span className="mt-4 inline-block text-sm font-medium text-neutral-900 group-hover:underline">Devam et →</span>
            </Link>
          ) : (
            <div key={r.href} className="rounded-xl border border-dashed border-neutral-200 p-5 opacity-60">
              <RoleBody {...r} />
              <span className="mt-4 inline-block text-sm text-neutral-500">Yakında</span>
            </div>
          ),
        )}
      </div>
    </Shell>
  );
}

function RoleBody({ title, who, text }: { title: string; who: string; text: string }) {
  return (
    <>
      <h3 className="text-lg font-semibold">{title}</h3>
      <p className="text-sm text-neutral-600">{who}</p>
      <p className="mt-3 text-sm text-neutral-700">{text}</p>
    </>
  );
}
