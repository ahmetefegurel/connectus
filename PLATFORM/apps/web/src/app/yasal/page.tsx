import Link from "next/link";
import { LEGAL_DOCS, LEGAL_VERSION } from "@/lib/legal-docs";

export const metadata = { title: "Yasal metinler · Al Götür" };

export default function LegalIndex() {
  return (
    <article className="legal-doc">
      <div className="eyebrow">Sürüm {LEGAL_VERSION}</div>
      <h1>Yasal metinler</h1>
      <p className="legal-intro">Kişisel verilerinizi nasıl işlediğimizi, hangi işlemlerin açık rızanıza bağlı olduğunu ve platformun kullanım koşullarını burada bulabilirsiniz.</p>
      <div className="legal-cards">
        {LEGAL_DOCS.map((d) => (
          <Link key={d.slug} href={`/yasal/${d.slug}`} className="legal-card">
            <strong>{d.title}</strong>
            <span>{d.short}</span>
          </Link>
        ))}
        <Link href="/izinlerim" className="legal-card">
          <strong>Gizlilik ve izinlerim</strong>
          <span>Verdiğiniz onayları görün, isteğe bağlı olanları açın ya da geri alın.</span>
        </Link>
      </div>
    </article>
  );
}
