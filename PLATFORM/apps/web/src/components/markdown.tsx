import { Fragment, type ReactNode } from "react";

/**
 * Model cevapları için küçük, güvenli markdown: **kalın**, *italik*, `kod`, başlık (#), madde (-, *, •) ve
 * numaralı liste (1.), paragraf. HTML üretmez; her şey React düğümü olarak çizilir (XSS yok).
 */
function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const rx = /(\*\*([^*]+)\*\*|__([^_]+)__|`([^`]+)`|\*([^*\s][^*]*)\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = rx.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${key}-${i++}`;
    if (m[2] ?? m[3]) out.push(<strong key={k}>{m[2] ?? m[3]}</strong>);
    else if (m[4]) out.push(<code key={k}>{m[4]}</code>);
    else if (m[5]) out.push(<em key={k}>{m[5]}</em>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

type Block = { kind: "p"; lines: string[] } | { kind: "ul" | "ol"; items: { text: string; depth: number }[] } | { kind: "h"; text: string };

export function Markdown({ text, className }: { text: string; className?: string }) {
  const blocks: Block[] = [];
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const line = raw.replace(/\s+$/, "");
    const indent = (line.match(/^\s*/)?.[0].length ?? 0) >= 2 ? 1 : 0;
    const t = line.trim();
    const prev = blocks[blocks.length - 1];
    if (!t) {
      // Liste maddeleri arasındaki boş satır listeyi bölmez (numara 1'den yeniden başlamasın)
      if (prev && (prev.kind === "ul" || prev.kind === "ol")) continue;
      blocks.push({ kind: "p", lines: [] });
      continue;
    }
    const h = t.match(/^#{1,4}\s+(.*)$/);
    const ul = t.match(/^[-*•]\s+(.*)$/);
    const ol = t.match(/^\d+[.)]\s+(.*)$/);
    if (h) blocks.push({ kind: "h", text: h[1]! });
    else if (ul || ol) {
      // Numaralı listenin altındaki girintili maddeler aynı listeye alt madde olarak girer
      const kind = ol && !indent ? "ol" : prev && (prev.kind === "ul" || prev.kind === "ol") && indent ? prev.kind : ol ? "ol" : "ul";
      const item = { text: (ul ?? ol)![1]!, depth: indent };
      if (prev && prev.kind === kind) prev.items.push(item);
      else blocks.push({ kind, items: [item] });
    } else if (prev && prev.kind === "p" && prev.lines.length) prev.lines.push(t);
    else if (prev && (prev.kind === "ul" || prev.kind === "ol") && indent) prev.items[prev.items.length - 1]!.text += ` ${t}`;
    else blocks.push({ kind: "p", lines: [t] });
  }

  return (
    <div className={`md ${className ?? ""}`}>
      {blocks.map((b, bi) => {
        if (b.kind === "h") return <h4 key={bi}>{inline(b.text, `h${bi}`)}</h4>;
        if (b.kind === "p")
          return b.lines.length ? (
            <p key={bi}>
              {b.lines.map((l, li) => (
                <Fragment key={li}>
                  {li > 0 && <br />}
                  {inline(l, `p${bi}-${li}`)}
                </Fragment>
              ))}
            </p>
          ) : null;
        // Üst maddeler ve altındaki girintili maddeler
        const groups: { text: string; subs: string[] }[] = [];
        for (const it of b.items) {
          if (it.depth > 0 && groups.length) groups[groups.length - 1]!.subs.push(it.text);
          else groups.push({ text: it.text, subs: [] });
        }
        const Tag = b.kind;
        return (
          <Tag key={bi}>
            {groups.map((g, gi) => (
              <li key={gi}>
                {inline(g.text, `l${bi}-${gi}`)}
                {g.subs.length > 0 && (
                  <ul>
                    {g.subs.map((s, si) => (
                      <li key={si}>{inline(s, `s${bi}-${gi}-${si}`)}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </Tag>
        );
      })}
    </div>
  );
}
