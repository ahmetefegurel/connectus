"use client";

import { useCallback, useEffect, useState } from "react";
import { cert, RuleList } from "@/components/connectus";
import { fmtDay, OpsHeader, useOps } from "@/components/ops/shell";
import { ErrorBox } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

type VerStatus = "PENDING" | "VERIFIED" | "REJECTED";
const VER_LABELS: Record<VerStatus, string> = { PENDING: "Bekliyor", VERIFIED: "Doğrulandı", REJECTED: "Reddedildi" };
const VER_TONE: Record<VerStatus, string> = { PENDING: "badge-warn", VERIFIED: "badge-ok", REJECTED: "badge-danger" };
const METHOD_LABEL: Record<string, string> = { FIELD_VISIT: "Saha ziyareti", VIDEO_CALL: "Görüntülü görüşme" };
const FILE_KIND: Record<string, string> = { VERGI_LEVHASI: "Vergi levhası", IMZA_SIRKULERI: "İmza sirküleri", MERSIS: "MERSİS kaydı", TICARET_SICIL: "Ticaret sicil gazetesi", DUKKAN_FOTO: "Dükkan fotoğrafı" };

interface SellerRow {
  id: string;
  legalName: string;
  taxIdType: string;
  taxId: string;
  city: string;
  district: string | null;
  sellerKind: "MANUFACTURER" | "WHOLESALER" | null;
  manufacturerBadge: boolean;
  verificationStatus: VerStatus;
  verificationMethod: string | null;
  createdAt: string;
  ibanOk: boolean;
  docs: number;
  verifiedDocs: number;
  fraudHigh: number;
  activeProducts: number;
  waitingDays: number | null;
}

interface Dossier {
  org: {
    id: string;
    legalName: string;
    taxIdType: string;
    taxId: string;
    taxOffice: string;
    mersisNo: string | null;
    city: string;
    district: string | null;
    address: string | null;
    sellerKind: "MANUFACTURER" | "WHOLESALER" | null;
    manufacturerBadge: boolean;
    iban: string | null;
    verificationStatus: VerStatus;
    verificationMethod: string | null;
    rejectionReason: string | null;
    verifiedAt: string | null;
    createdAt: string;
    profile: { about?: string; foundedYear?: number; employees?: string; capacity?: string; mainProducts?: string[] } | null;
    membershipTier: string;
  };
  people: {
    id: string;
    fullName: string;
    email: string;
    phone: string | null;
    role: string;
    /** Operatör sinyali: hatta SIM değişikliği ve hat sahibi eşleşmesi */
    line: { level: "temiz" | "dikkat" | "yuksek" | "bilinmiyor"; text: string } | null;
    holder: { result: string; text: string } | null;
  }[];
  files: { id: string; kind: string; url: string; createdAt: string }[];
  documents: {
    id: string;
    docType: string;
    fileName: string;
    documentNo: string | null;
    issuer: string | null;
    validUntil: string | null;
    verdict: string;
    fraud: { level: "temiz" | "supheli" | "yuksek"; summary: string };
    source: string;
  }[];
  products: { active: number; total: number };
  checks: { key: string; label: string; status: string; detail: string }[];
  suggestedMethod: "FIELD_VISIT" | "VIDEO_CALL";
  canApprove: boolean;
  blockers: string[];
}

const ibanFmt = (iban: string) => iban.replace(/\s+/g, "").replace(/(.{4})/g, "$1 ").trim();

function DossierView({ id, onChanged }: { id: string; onChanged: () => void }) {
  const [d, setD] = useState<Dossier | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [method, setMethod] = useState<"FIELD_VISIT" | "VIDEO_CALL">("VIDEO_CALL");
  const [badge, setBadge] = useState(false);
  const [mode, setMode] = useState<"idle" | "approve" | "reject">("idle");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    api<Dossier>(`/admin/sellers/${id}/dosya`)
      .then((x) => {
        setD(x);
        setMethod(x.suggestedMethod);
        setBadge(false);
      })
      .catch((e) => setError(errMsg(e)));
  }, [id]);
  useEffect(() => {
    setD(null);
    setMode("idle");
    setReason("");
    setDone(null);
    load();
  }, [load]);

  const send = async (body: unknown, msg: string) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/admin/sellers/${id}/verify`, { body });
      setDone(msg);
      setMode("idle");
      load();
      onChanged();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  if (!d) return <div className="card empty">{error ? <ErrorBox error={error} /> : "Dosya yükleniyor…"}</div>;
  const o = d.org;
  const capacityCheck = d.checks.find((c) => c.key === "uretici");

  return (
    <div className="card stack ops-dossier">
      <div className="row-between" style={{ alignItems: "flex-start" }}>
        <div>
          <h2 style={{ margin: 0 }}>{o.legalName}</h2>
          <div className="subtle">
            {o.sellerKind === "MANUFACTURER" ? "Üretici" : "Toptancı"} · {o.district ? `${o.district} / ` : ""}
            {o.city} · Başvuru {fmtDay(o.createdAt)}
          </div>
        </div>
        <span className={`badge ${VER_TONE[o.verificationStatus]}`}>{VER_LABELS[o.verificationStatus]}</span>
      </div>

      {done && <div className="alert alert-ok">{done}</div>}
      {o.verificationStatus === "VERIFIED" && (
        <div className="subtle">
          {fmtDay(o.verifiedAt)} tarihinde {METHOD_LABEL[o.verificationMethod ?? ""] ?? "doğrulama"} ile onaylandı{o.manufacturerBadge ? ", üretici rozeti var" : ""}.
        </div>
      )}
      {o.verificationStatus === "REJECTED" && o.rejectionReason && <div className="alert alert-warn">Red nedeni: {o.rejectionReason}</div>}

      <section>
        <h3 className="ops-h3">Kontrol listesi</h3>
        <RuleList rules={d.checks} />
      </section>

      <section className="ops-facts">
        <div>
          <h3 className="ops-h3">Firma</h3>
          <dl className="ops-dl">
            <dt>{o.taxIdType}</dt>
            <dd className="mono">{o.taxId}</dd>
            <dt>Vergi dairesi</dt>
            <dd>{o.taxOffice}</dd>
            {o.mersisNo && (
              <>
                <dt>MERSİS</dt>
                <dd className="mono">{o.mersisNo}</dd>
              </>
            )}
            <dt>Adres</dt>
            <dd>{o.address ? `${o.address}, ${o.district ?? ""} / ${o.city}` : `${o.city} (açık adres yok)`}</dd>
            <dt>IBAN</dt>
            <dd className="mono">{o.iban ? ibanFmt(o.iban) : "—"}</dd>
            {o.profile?.foundedYear && (
              <>
                <dt>Kuruluş</dt>
                <dd>{o.profile.foundedYear}</dd>
              </>
            )}
            {o.profile?.employees && (
              <>
                <dt>Çalışan</dt>
                <dd>{o.profile.employees}</dd>
              </>
            )}
            {o.profile?.capacity && (
              <>
                <dt>Kapasite</dt>
                <dd>{o.profile.capacity}</dd>
              </>
            )}
            <dt>Katalog</dt>
            <dd>
              {d.products.active} yayında ürün{d.products.total > d.products.active ? ` (toplam ${d.products.total})` : ""}
            </dd>
          </dl>
        </div>
        <div>
          <h3 className="ops-h3">Yetkililer</h3>
          {d.people.length === 0 ? (
            <div className="subtle">Kullanıcı yok.</div>
          ) : (
            <ul className="ops-people">
              {d.people.map((p) => (
                <li key={p.id}>
                  <strong>{p.fullName}</strong>
                  <div className="subtle">
                    {p.email}
                    {p.phone ? ` · ${p.phone}` : " · telefon yok"}
                  </div>
                  {p.phone && (p.holder || p.line) && (
                    <div className="ops-person-line">
                      {p.holder && p.holder.result !== "telefon_yok" && (
                        <span className={`badge ${p.holder.result === "true" ? "badge-ok" : "badge-warn"}`}>
                          {p.holder.result === "true" ? "Hat kendi adına" : p.holder.result === "false" ? "Hat başka biri adına" : "Hat sahibi sorgulanamadı"}
                        </span>
                      )}
                      {p.line && (p.line.level === "yuksek" || p.line.level === "dikkat") && (
                        <span className={`badge ${p.line.level === "yuksek" ? "badge-danger" : "badge-warn"}`}>{p.line.text}</span>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {o.profile?.about && (
            <>
              <h3 className="ops-h3" style={{ marginTop: 14 }}>
                Firma tanıtımı
              </h3>
              <p className="subtle" style={{ margin: 0 }}>
                {o.profile.about}
              </p>
            </>
          )}
        </div>
      </section>

      <section>
        <h3 className="ops-h3">Belgeler</h3>
        {d.documents.length === 0 && d.files.length === 0 ? (
          <div className="subtle">Belge yüklenmemiş. Doğrulama görüşmesinde vergi levhası ve imza sirküleri istenmeli.</div>
        ) : (
          <div className="ops-docs">
            {d.documents.map((x) => (
              <div key={x.id} className="ops-doc">
                <div className="row-between">
                  <strong>{cert(x.docType)}</strong>
                  <span className={`badge ${x.fraud.level === "yuksek" ? "badge-danger" : x.fraud.level === "supheli" || x.verdict !== "tutarli" ? "badge-warn" : "badge-ok"}`}>
                    {x.fraud.level === "yuksek" ? "Sahtecilik şüphesi" : x.fraud.level === "supheli" ? "İncelenmeli" : x.verdict === "tutarli" ? "Tutarlı" : x.verdict === "tutarsiz" ? "Profille çelişiyor" : "İncelenmeli"}
                  </span>
                </div>
                <div className="subtle">
                  {x.issuer ?? "Düzenleyen okunamadı"} · No <span className="mono">{x.documentNo ?? "—"}</span> · Geçerlilik {x.validUntil ?? "—"}
                </div>
                {x.fraud.level !== "temiz" && <div className="ops-doc-note">{x.fraud.summary}</div>}
              </div>
            ))}
            {d.files.map((f) => (
              <div key={f.id} className="ops-doc">
                <div className="row-between">
                  <strong>{FILE_KIND[f.kind] ?? f.kind}</strong>
                  <a href={f.url} target="_blank" rel="noreferrer" className="link-btn">
                    Dosyayı aç
                  </a>
                </div>
                <div className="subtle">Yüklendi {fmtDay(f.createdAt)}</div>
              </div>
            ))}
          </div>
        )}
      </section>

      {o.verificationStatus !== "VERIFIED" && (
        <section className="ops-decision">
          <h3 className="ops-h3">Karar</h3>
          {!d.canApprove && (
            <div className="alert alert-warn">
              Onay için önce şunlar düzelmeli: {d.blockers.join(", ")}. Satıcıdan eksikleri tamamlamasını isteyebilir ya da başvuruyu nedeniyle reddedebilirsiniz.
            </div>
          )}
          {mode === "idle" && (
            <div className="row" style={{ flexWrap: "wrap" }}>
              <button className="btn btn-ok btn-sm" disabled={!d.canApprove} onClick={() => setMode("approve")}>
                Onaylamaya geç
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => setMode("reject")}>
                Reddet
              </button>
            </div>
          )}
          {mode === "approve" && (
            <div className="ops-confirm stack">
              <div className="ops-choice">
                <span className="subtle">Doğrulama yöntemi</span>
                <div className="chips">
                  {(["FIELD_VISIT", "VIDEO_CALL"] as const).map((m) => (
                    <button key={m} type="button" className={`chip ${method === m ? "active" : ""}`} onClick={() => setMethod(m)}>
                      {METHOD_LABEL[m]}
                      {m === d.suggestedMethod ? " (önerilen)" : ""}
                    </button>
                  ))}
                </div>
                <span className="subtle">İstanbul pilotunda dükkan yerinde görülür, diğer illerde görüntülü görüşmeyle belgeler canlı kontrol edilir.</span>
              </div>
              {o.sellerKind === "MANUFACTURER" && (
                <label className="toggle">
                  <input type="checkbox" checked={badge} onChange={(e) => setBadge(e.target.checked)} />
                  Üretici rozeti ver
                  {capacityCheck?.status !== "gecti" && <span className="subtle"> · kapasite raporu yok, üretimi kendi gözünüzle gördüyseniz verin</span>}
                </label>
              )}
              <p className="subtle" style={{ margin: 0 }}>
                Onaylayınca satıcının ürünleri satışa açılır ve ödeme kuruluşunda alt üye işyeri hesabı açılır. Bu işlem denetim kaydına adınızla yazılır.
              </p>
              <div className="row" style={{ flexWrap: "wrap" }}>
                <button
                  className="btn btn-ok btn-sm"
                  disabled={busy}
                  onClick={() => send({ approve: true, method, manufacturerBadge: badge }, `${o.legalName} doğrulandı, ürünleri satışa açıldı.`)}
                >
                  {busy ? "Onaylanıyor…" : `${METHOD_LABEL[method]} ile onayla`}
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => setMode("idle")}>
                  Vazgeç
                </button>
              </div>
            </div>
          )}
          {mode === "reject" && (
            <div className="ops-confirm stack">
              <div className="field">
                <label>Red nedeni (satıcıya gösterilir)</label>
                <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Örn. Vergi levhasındaki unvan başvurudaki unvanla aynı değil; güncel levhayla yeniden başvurun." />
              </div>
              <div className="row" style={{ flexWrap: "wrap" }}>
                <button className="btn btn-danger btn-sm" disabled={busy || reason.trim().length < 10} onClick={() => send({ approve: false, reason: reason.trim() }, "Başvuru reddedildi, neden satıcıya gösterilecek.")}>
                  {busy ? "Kaydediliyor…" : "Başvuruyu reddet"}
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => setMode("idle")}>
                  Vazgeç
                </button>
                {reason.trim().length > 0 && reason.trim().length < 10 && <span className="subtle">Satıcının ne yapacağını anlayacağı bir neden yazın.</span>}
              </div>
            </div>
          )}
          <ErrorBox error={error} />
        </section>
      )}
    </div>
  );
}

export default function SellerVerification() {
  const { refresh } = useOps();
  const [filter, setFilter] = useState<VerStatus | "">("PENDING");
  const [rows, setRows] = useState<SellerRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [q, setQ] = useState("");

  // Başka ekrandan "satıcı dosyasını aç" ile gelindiyse o satıcıyı seç
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("id");
    if (id) {
      setFilter("");
      setSelected(id);
    }
  }, []);

  const [tick, setTick] = useState(0);
  const load = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    let live = true;
    setError(null);
    api<SellerRow[]>(`/admin/sellers${filter ? `?status=${filter}` : ""}`)
      .then((r) => {
        if (!live) return;
        setRows(r);
        setSelected((cur) => (cur && r.some((x) => x.id === cur) ? cur : (r[0]?.id ?? null)));
      })
      .catch((e) => live && setError(errMsg(e)));
    return () => {
      live = false;
    };
  }, [filter, tick]);

  const shown = (rows ?? []).filter((r) => !q.trim() || r.legalName.toLocaleLowerCase("tr").includes(q.trim().toLocaleLowerCase("tr")) || r.taxId.includes(q.trim()));

  return (
    <div className="stack-lg">
      <OpsHeader
        title="Satıcı doğrulama"
        lead="Başvuran satıcının vergi numarası, IBAN, adres ve belgeleri tek dosyada. Yüksek şüpheli belgesi olan satıcı onaylanamaz."
      />
      <div className="row" style={{ flexWrap: "wrap", gap: 10 }}>
        <div className="chips">
          {(["PENDING", "VERIFIED", "REJECTED", ""] as const).map((f) => (
            <button key={f || "all"} className={`chip ${filter === f ? "active" : ""}`} onClick={() => setFilter(f)}>
              {f ? VER_LABELS[f] : "Tümü"}
            </button>
          ))}
        </div>
        <input className="ops-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Unvan ya da vergi no ile ara" />
      </div>
      <ErrorBox error={error} />
      {rows && shown.length === 0 ? (
        <div className="card empty">{filter === "PENDING" ? "Doğrulama bekleyen satıcı yok." : "Bu filtrede satıcı yok."}</div>
      ) : (
        <div className="ops-split">
          <ul className="ops-list" aria-label="Satıcılar">
            {shown.map((r) => (
              <li key={r.id}>
                <button className={`ops-list-item${selected === r.id ? " active" : ""}`} onClick={() => setSelected(r.id)}>
                  <span className="row-between">
                    <strong>{r.legalName}</strong>
                    <span className={`badge ${VER_TONE[r.verificationStatus]}`}>{VER_LABELS[r.verificationStatus]}</span>
                  </span>
                  <span className="subtle">
                    {r.sellerKind === "MANUFACTURER" ? "Üretici" : "Toptancı"} · {r.city}
                    {r.waitingDays != null ? ` · ${r.waitingDays === 0 ? "bugün başvurdu" : `${r.waitingDays} gündür bekliyor`}` : ""}
                  </span>
                  <span className="ops-list-flags">
                    <span className={r.ibanOk ? "flag ok" : "flag bad"}>{r.ibanOk ? "IBAN tamam" : "IBAN eksik"}</span>
                    <span className={r.verifiedDocs ? "flag ok" : "flag warn"}>
                      {r.verifiedDocs}/{r.docs} belge tutarlı
                    </span>
                    {r.fraudHigh > 0 && <span className="flag bad">Şüpheli belge</span>}
                    <span className={r.activeProducts ? "flag ok" : "flag warn"}>{r.activeProducts} ürün</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {selected && (
            <DossierView
              id={selected}
              onChanged={() => {
                load();
                refresh();
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
