"use client";

import { formatTL } from "@tedarikhub/shared";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Kpi } from "@/components/dashboard";
import { fmtDateTime, OpsHeader } from "@/components/ops/shell";
import { ErrorBox } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

interface Impact {
  generatedAt: string;
  escrow: { orders: number; volume: number; heldNow: number; heldOrders: number; disputes: number; disputeRate: number; disputedHeld: number; refunded: number };
  risk: {
    trainOrders: number;
    testOrders: number;
    split: string;
    eventRate: number;
    auc: number;
    karneAuc: number | null;
    top20Capture: number;
    highBand: unknown;
    note: string;
  };
  docs: { checked: number; flagged: number; high: number };
  operator: { lines: number; recentSwap: number; watch: number; holderMismatch: number; holds: number; live: boolean };
  vade: { financed: number; outstanding: number; open: number; overdue: number; overdueAmount: number; collection: number; paid: number; onTimeRate: number | null; feeEarned: number };
  leakage: { flagged: number; messages: number };
  pilot: { metric: string; how: string }[];
}

const pct = (x: number | null | undefined, digits = 0) => (x == null ? "—" : `%${(x * 100).toLocaleString("tr-TR", { maximumFractionDigits: digits })}`);
const num = (x: number, digits = 2) => x.toLocaleString("tr-TR", { maximumFractionDigits: digits });

function Section({ title, href, lead, children }: { title: string; href?: string; lead: ReactNode; children: ReactNode }) {
  return (
    <section className="stack">
      <div className="row-between">
        <div>
          <h2 style={{ fontSize: 20, marginBottom: 4 }}>{title}</h2>
          <p className="subtle" style={{ margin: 0 }}>{lead}</p>
        </div>
        {href && (
          <Link href={href} className="btn btn-ghost btn-sm">
            Ekrana git
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

export default function ImpactPage() {
  const [d, setD] = useState<Impact | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Impact>("/admin/etki").then(setD).catch((e) => setError(errMsg(e)));
  }, []);

  return (
    <div className="stack-lg">
      <OpsHeader
        title="Etki ölçümü"
        lead="Her korumanın bu kurulumda ne yaptığı, kendi kaydından sayılır. Tahmini kazanç yazmıyoruz; pilotta ölçülecekler en altta."
        action={d ? <span className="subtle" style={{ fontSize: 13 }}>{fmtDateTime(d.generatedAt)} itibarıyla</span> : undefined}
      />
      <ErrorBox error={error} />
      {!d && !error && <div className="card empty">Yükleniyor…</div>}

      {d && (
        <>
          <div className="alert alert-info">
            Buradaki sipariş, belge, hat ve vade kayıtları demo hesaplarının kurgusal verisidir. Risk modeli ise ayrı bir sentetik veri setinde, zamana göre
            bölünerek doğrulandı. İkisi de gerçek müşteri sonucu değildir.
          </div>

          <Section title="Güvenli ödeme" href="/yonetim/siparisler" lead="Para teslimat onaylanana kadar platformda bekler; sorun çıkarsa iade buradan yapılır.">
            <div className="kpi-grid">
              <Kpi label="Ödenen sipariş" value={d.escrow.orders} hint={formatTL(d.escrow.volume)} icon="package" />
              <Kpi label="Şu an güvencede" value={formatTL(d.escrow.heldNow)} hint={`${d.escrow.heldOrders} açık sipariş`} accent icon="lock" />
              <Kpi label="İtiraz oranı" value={pct(d.escrow.disputeRate, 1)} hint={`${d.escrow.disputes} itiraz`} icon="hand" />
              <Kpi label="Alıcıya iade" value={formatTL(d.escrow.refunded)} hint={`İtirazda bekleyen ${formatTL(d.escrow.disputedHeld)}`} icon="wallet" />
            </div>
          </Section>

          <Section title="Sipariş risk modeli" href="/yonetim" lead="Siparişin sorunlu olma olasılığı; satıcı karnesine sohbet ve sipariş sinyalleri eklenir.">
            <div className="kpi-grid">
              <Kpi label="Ayırt etme gücü (AUC)" value={num(d.risk.auc)} hint={d.risk.karneAuc != null ? `Yalnız karne: ${num(d.risk.karneAuc)}` : undefined} accent icon="chart" />
              <Kpi label="En riskli %20'de yakalanan" value={pct(d.risk.top20Capture)} hint="sorunlu siparişlerin payı" icon="shield" />
              <Kpi label="Sorun oranı" value={pct(d.risk.eventRate, 1)} hint="test dönemindeki siparişlerde" icon="eye" />
              <Kpi label="Doğrulama" value={`${num(d.risk.testOrders, 0)} sipariş`} hint={`${num(d.risk.trainOrders, 0)} siparişle eğitildi · ${d.risk.split}`} icon="check" />
            </div>
            {d.risk.note && <p className="subtle" style={{ margin: 0, fontSize: 13.5 }}>{d.risk.note}</p>}
          </Section>

          <Section title="Belge sahteciliği" href="/yonetim/belgeler" lead="Satıcının yüklediği vergi levhası, imza sirküleri ve benzeri belgeler sahtecilik işaretlerine göre taranır.">
            <div className="kpi-grid">
              <Kpi label="Taranan belge" value={d.docs.checked} icon="eye" />
              <Kpi label="İşaretlenen" value={d.docs.flagged} hint="en az bir şüpheli bulgu" icon="spark" />
              <Kpi label="Yüksek risk" value={d.docs.high} hint="onay öncesi elle inceleme" accent icon="shield" />
            </div>
          </Section>

          <Section
            title="Operatör sinyali"
            href="/yonetim/operator"
            lead={d.operator.live ? "Operatörden canlı SIM değişikliği ve hat sahibi kontrolü." : "SIM değişikliği ve hat sahibi kontrolü; bu kurulumda operatör yanıtları örnektir."}
          >
            <div className="kpi-grid">
              <Kpi label="İzlenen hat" value={d.operator.lines} icon="lock" />
              <Kpi label="Yakın zamanda SIM değişen" value={d.operator.recentSwap} hint={`${d.operator.watch} hat dikkatte`} icon="clock" />
              <Kpi label="Hat sahibi uyuşmayan" value={d.operator.holderMismatch} icon="eye" />
              <Kpi label="Durdurulan IBAN değişikliği" value={d.operator.holds} hint="ele geçirilmiş hesap şüphesi" accent icon="shield" />
            </div>
          </Section>

          <Section title="Vadeli alım" href="/yonetim/vade" lead="Finansman ortağı satıcıya peşin öder, alıcı vadede geri öder; gecikmeler takip edilir.">
            <div className="kpi-grid">
              <Kpi label="Finanse edilen" value={formatTL(d.vade.financed)} hint={`Açık borç ${formatTL(d.vade.outstanding)}`} accent icon="wallet" />
              <Kpi label="Zamanında ödeme" value={pct(d.vade.onTimeRate)} hint={`${d.vade.paid} kapanan vade`} icon="check" />
              <Kpi label="Vadesi geçen" value={d.vade.overdue} hint={`${formatTL(d.vade.overdueAmount)} · ${d.vade.collection} tahsilatta`} icon="clock" />
              <Kpi label="Vade farkı" value={formatTL(d.vade.feeEarned)} hint="finansman ortağına geçer" icon="chart" />
            </div>
          </Section>

          <Section title="Platform dışına çekme" href="/yonetim/kacak" lead="Sohbette telefon, IBAN veya dışarıda anlaşma teklifi yakalanır ve alıcıya uyarı gösterilir.">
            <div className="kpi-grid">
              <Kpi label="Uyarı verilen mesaj" value={d.leakage.flagged} hint={`${d.leakage.messages} mesaj tarandı`} icon="chat" />
            </div>
          </Section>

          <section className="card stack">
            <div>
              <h2 style={{ fontSize: 20, marginBottom: 4 }}>Bu sayfa ne kanıtlıyor, ne kanıtlamıyor</h2>
              <p className="subtle" style={{ margin: 0 }}>
                Kanıtladığı: her koruma uçtan uca çalışıyor ve kayıt bırakıyor. Kanıtlamadığı: gerçek kullanıcıda ne kadar kayıp önlendiği. Bunu ancak pilot
                gösterir; pilotta şunları ölçeceğiz:
              </p>
            </div>
            <div className="op-how">
              {d.pilot.map((p) => (
                <div key={p.metric} className="op-how-item">
                  <strong>{p.metric}</strong>
                  <span>{p.how}</span>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
