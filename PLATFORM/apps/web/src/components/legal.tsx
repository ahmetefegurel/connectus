import Link from "next/link";
import { LEGAL_DOCS, LEGAL_VERSION, type Block, type LegalDoc } from "@/lib/legal-docs";

function BlockView({ b }: { b: Block }) {
  if (typeof b === "string") return <p>{b}</p>;
  if ("list" in b)
    return (
      <ul>
        {b.list.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    );
  if ("note" in b) return <div className="legal-note">{b.note}</div>;
  return (
    <div className="legal-table-wrap">
      <table className="legal-table">
        <thead>
          <tr>
            {b.table.head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {b.table.rows.map((r) => (
            <tr key={r.join("|")}>
              {r.map((c, i) => (
                <td key={i}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function LegalDocView({ doc }: { doc: LegalDoc }) {
  return (
    <article className="legal-doc">
      <div className="eyebrow">Yasal metinler · Sürüm {LEGAL_VERSION}</div>
      <h1>{doc.title}</h1>
      <p className="legal-intro">{doc.intro}</p>
      {doc.sections.map((s) => (
        <section key={s.h}>
          <h2>{s.h}</h2>
          {s.body.map((b, i) => (
            <BlockView key={i} b={b} />
          ))}
        </section>
      ))}
      <LegalNav current={doc.slug} />
    </article>
  );
}

export function LegalNav({ current }: { current?: string }) {
  return (
    <nav className="legal-nav" aria-label="Yasal metinler">
      {LEGAL_DOCS.map((d) => (
        <Link key={d.slug} href={`/yasal/${d.slug}`} className={d.slug === current ? "is-current" : ""}>
          {d.title}
        </Link>
      ))}
      <Link href="/izinlerim">Gizlilik ve izinlerim</Link>
    </nav>
  );
}

/** Sayfa altı: yasal metin bağlantıları (her sayfada) */
export function LegalFooter() {
  return (
    <footer className="legal-footer">
      <span>© {new Date().getFullYear()} Al Götür</span>
      {LEGAL_DOCS.map((d) => (
        <Link key={d.slug} href={`/yasal/${d.slug}`}>
          {d.title}
        </Link>
      ))}
    </footer>
  );
}
