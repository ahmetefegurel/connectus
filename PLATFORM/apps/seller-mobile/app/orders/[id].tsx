import { Stack, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, Text, View } from "react-native";
import { PhotoPicker } from "@/src/components/PhotoPicker";
import { statusLabel, statusTone } from "@/src/components/orderStatus";
import { Button, Card, Chip, Field, Loading, Notice, Row, SectionTitle, StatusBadge, styles } from "@/src/components/ui";
import { api, errorMessage } from "@/src/lib/api";
import { ETTN_RE } from "@/src/lib/constants";
import { formatDate, formatTL, formatVat, packLabel } from "@/src/lib/format";
import type { Carrier, OrderDetail, Settlement } from "@/src/lib/types";

const PAYMENT_LABELS: Record<OrderDetail["method"], string> = {
  CARD: "Kredi kartı (tek çekim)",
  CARD_INSTALLMENT: "Kredi kartı (taksitli)",
  BANK_TRANSFER: "Havale / EFT",
};

const SETTLEMENT_LABELS: Record<string, string> = {
  PARTIAL_RELEASE: "Kısmi ödeme (itiraz dışı tutar)",
  FINAL_RELEASE: "Hakediş",
};

export default function OrderDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setOrder(await api.order(id));
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  if (!order) {
    return error ? (
      <View style={styles.scrollContent}>
        <Notice kind="error">{error}</Notice>
        <Button title="Tekrar dene" onPress={() => void load()} />
      </View>
    ) : (
      <Loading />
    );
  }

  const addr = order.shippingAddress;
  const isPinDelivery = order.status === "SHIPPED" && order.shipment && order.shipment.mode !== "PARCEL";

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={90}>
      <Stack.Screen options={{ title: `Sipariş #${order.orderNo}` }} />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
      >
        {error ? <Notice kind="error">{error}</Notice> : null}
        <Card>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <Text style={styles.title}>#{order.orderNo}</Text>
            <StatusBadge label={statusLabel(order.status)} tone={statusTone(order.status)} />
          </View>
          <Row label="Tarih" value={formatDate(order.createdAt)} />
          <Row label="Ödeme" value={PAYMENT_LABELS[order.method] ?? order.method} />
          <Row label="Tutar (KDV hariç)" value={formatTL(order.net)} />
          <Row label="KDV" value={formatTL(order.vat)} />
          <Row label="Toplam" value={formatTL(order.gross)} />
          {order.autoAcceptAt && order.status === "DELIVERED" && (
            <Row label="Otomatik onay" value={formatDate(order.autoAcceptAt)} />
          )}
          {order.cancelReason ? <Row label="İptal nedeni" value={order.cancelReason} /> : null}
        </Card>

        <SectionTitle>Alıcı ve teslimat adresi</SectionTitle>
        <Card>
          {order.buyer && <Text style={styles.title}>{order.buyer.legalName}</Text>}
          {addr ? (
            <>
              <Text style={styles.body}>{addr.fullName}</Text>
              <Text style={styles.body}>{addr.phone}</Text>
              <Text style={styles.body}>{addr.line}</Text>
              <Text style={styles.body}>
                {addr.district} / {addr.city}
              </Text>
            </>
          ) : (
            <Text style={styles.muted}>Adres bilgisi yok</Text>
          )}
        </Card>

        <SectionTitle>Ürünler</SectionTitle>
        {order.items.map((it) => (
          <Card key={it.id}>
            <Text style={styles.title}>{it.titleSnapshot}</Text>
            <Text style={styles.body}>Renk: {it.color}</Text>
            <Text style={styles.body}>{packLabel(it)}</Text>
            <Text style={styles.body}>
              {it.packs} paket · {it.pieces} adet · adet {formatTL(it.unitPrice)}
            </Text>
            <Text style={styles.muted}>
              KDV {formatVat(it.vatRate)} · Toplam {formatTL(it.gross)}
            </Text>
          </Card>
        ))}

        {order.invoiceEttn && (
          <>
            <SectionTitle>Fatura</SectionTitle>
            <Card>
              <Row label="ETTN" value={order.invoiceEttn} />
            </Card>
          </>
        )}

        {order.shipment && (
          <>
            <SectionTitle>Gönderi</SectionTitle>
            <Card>
              <Row label="Taşıyıcı" value={order.shipment.carrierCode} />
              {order.shipment.trackingNumber ? <Row label="Takip no" value={order.shipment.trackingNumber} /> : null}
              <Row label="Gönderim" value={formatDate(order.shipment.shippedAt)} />
              {order.shipment.deliveredAt ? <Row label="Teslim" value={formatDate(order.shipment.deliveredAt)} /> : null}
            </Card>
          </>
        )}

        {order.dispute && (
          <Notice kind="error">Bu sipariş için alıcı itiraz açtı. Platform ekibi inceliyor; itiraz edilen tutar blokede bekler.</Notice>
        )}

        {/* ── Satıcı aksiyonları (duruma göre) ── */}
        {order.status === "PAID_HELD" && !order.invoiceEttn && <InvoiceForm orderId={order.id} onDone={load} />}
        {order.status === "PAID_HELD" && order.invoiceEttn && <ShipForm orderId={order.id} onDone={load} />}
        {isPinDelivery && <PinForm orderId={order.id} onDone={load} />}
        {order.status === "SHIPPED" && order.shipment?.mode === "PARCEL" && (
          <Notice kind="info">Teslim bilgisi kargo firmasından otomatik alınır.</Notice>
        )}
        {order.status === "PAID_HELD" && <CancelForm orderId={order.id} onDone={load} />}

        {order.settlements && order.settlements.length > 0 && (
          <>
            <SectionTitle>Hakediş</SectionTitle>
            {order.settlements.map((st) => (
              <SettlementCard key={st.id} s={st} />
            ))}
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function SettlementCard({ s }: { s: Settlement }) {
  return (
    <Card>
      <Text style={styles.title}>{SETTLEMENT_LABELS[s.kind] ?? s.kind}</Text>
      <Row label="Mal bedeli (KDV dahil)" value={formatTL(s.goodsGross)} />
      <Row label="Platform güvenli ödeme bedeli" value={`− ${formatTL(s.platformFee)}`} />
      <Row label="Güvenli ödeme bedeli KDV" value={`− ${formatTL(s.platformFeeVat)}`} />
      <Row label="Ödeme işlem bedeli" value={`− ${formatTL(s.paymentFee)}`} />
      <Row label="Stopaj" value={`− ${formatTL(s.stopaj)}`} />
      <Row label="Hesabınıza geçen" value={formatTL(s.payout)} />
      <Text style={styles.muted}>{formatDate(s.createdAt)}</Text>
    </Card>
  );
}

type FormProps = { orderId: string; onDone: () => Promise<void> };

function InvoiceForm({ orderId, onDone }: FormProps) {
  const [ettn, setEttn] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    const v = ettn.trim();
    if (!ETTN_RE.test(v)) {
      setErr("ETTN 36 karakterlik bir koddur (ör. 1a2b3c4d-1234-5678-9abc-123456789abc). Faturanızın üzerinde yazar.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await api.attachInvoice(orderId, v);
      await onDone();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <Text style={styles.title}>1. Adım: e-Fatura ekleyin</Text>
      <Notice kind="warning">Faturasız gönderim yapılamaz. Önce e-Fatura / e-Arşiv faturanızı kesip ETTN numarasını girin.</Notice>
      <Field
        label="Fatura ETTN"
        value={ettn}
        onChangeText={setEttn}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
      />
      {err ? <Notice kind="error">{err}</Notice> : null}
      <Button title="Faturayı Kaydet" onPress={() => void submit()} loading={busy} />
    </Card>
  );
}

function ShipForm({ orderId, onDone }: FormProps) {
  const [carriers, setCarriers] = useState<Carrier[]>([]);
  const [code, setCode] = useState<string | null>(null);
  const [tracking, setTracking] = useState("");
  const [proof, setProof] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api
      .carriers()
      .then(setCarriers)
      .catch((e) => setErr(errorMessage(e)));
  }, []);

  const carrier = carriers.find((c) => c.code === code);
  const needsProof = carrier && carrier.mode !== "PARCEL";

  const submit = async () => {
    if (!carrier) return setErr("Kargo firması seçin");
    let input: { carrierCode: string; trackingNumber?: string; proofPhotoUrl?: string };
    if (carrier.mode === "PARCEL") {
      const t = tracking.trim();
      if (!t) return setErr("Kargo takip numarasını girin");
      input = { carrierCode: carrier.code, trackingNumber: t };
    } else {
      if (proof.length === 0) return setErr("Ambar fişinin fotoğrafını çekin veya seçin");
      // TODO: upload to object storage → send URLs. Yükleme uç noktası gelene kadar
      // fotoğraf seçimi zorunlu tutulup yer tutucu bir https adresi gönderiliyor.
      input = { carrierCode: carrier.code, proofPhotoUrl: `https://uploads.tedarikhub.invalid/proof/${orderId}.jpg` };
    }
    setBusy(true);
    setErr(null);
    try {
      await api.ship(orderId, input);
      await onDone();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <Text style={styles.title}>2. Adım: Kargoya verin</Text>
      <Text style={styles.label}>Nasıl gönderiyorsunuz?</Text>
      <View style={styles.chipWrap}>
        {carriers.map((c) => (
          <Chip
            key={c.code}
            label={c.platformContracted ? `${c.name} (anlaşmalı)` : c.name}
            selected={c.code === code}
            onPress={() => setCode(c.code)}
          />
        ))}
      </View>
      {carrier?.mode === "PARCEL" && (
        <Field
          label="Kargo takip numarası"
          value={tracking}
          onChangeText={setTracking}
          autoCapitalize="characters"
          autoCorrect={false}
          hint="Kargo fişinin üzerindeki numara"
        />
      )}
      {needsProof && (
        <View style={{ gap: 8 }}>
          <Text style={styles.label}>Ambar / teslim fişi fotoğrafı</Text>
          <PhotoPicker uris={proof} onChange={setProof} multiple={false} max={1} />
          <Text style={styles.muted}>Teslimatta alıcıdan 6 haneli teslimat kodunu almayı unutmayın.</Text>
        </View>
      )}
      {err ? <Notice kind="error">{err}</Notice> : null}
      <Button title="Gönderildi olarak işaretle" onPress={() => void submit()} loading={busy} disabled={!carrier} />
    </Card>
  );
}

function PinForm({ orderId, onDone }: FormProps) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    if (!/^\d{6}$/.test(pin)) return setErr("Teslimat kodu 6 haneli olmalı");
    setBusy(true);
    setErr(null);
    try {
      await api.deliverWithPin(orderId, pin);
      Alert.alert("Teslim edildi", "Teslimat onaylandı.");
      await onDone();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <Text style={styles.title}>Teslimat kodunu gir</Text>
      <Text style={styles.body}>Malı teslim ederken alıcıdan 6 haneli kodu isteyin ve buraya yazın.</Text>
      <Field
        label="Teslimat kodu"
        value={pin}
        onChangeText={(v) => setPin(v.replace(/\D/g, "").slice(0, 6))}
        keyboardType="number-pad"
        maxLength={6}
        placeholder="______"
      />
      {err ? <Notice kind="error">{err}</Notice> : null}
      <Button title="Teslimatı Onayla" variant="success" onPress={() => void submit()} loading={busy} />
    </Card>
  );
}

function CancelForm({ orderId, onDone }: FormProps) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const doCancel = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api.cancel(orderId, reason.trim());
      await onDone();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = () => {
    if (reason.trim().length < 3) return setErr("İptal nedenini yazın");
    Alert.alert("Siparişi iptal et", "Alıcıya tam iade yapılacak. Bu işlem geri alınamaz.", [
      { text: "Vazgeç", style: "cancel" },
      { text: "İptal Et", style: "destructive", onPress: () => void doCancel() },
    ]);
  };

  if (!open) return <Button title="Siparişi iptal et" variant="secondary" onPress={() => setOpen(true)} />;
  return (
    <Card>
      <Text style={styles.title}>Siparişi iptal et</Text>
      <Field label="İptal nedeni" value={reason} onChangeText={setReason} placeholder="ör. Stok tükendi" multiline />
      {err ? <Notice kind="error">{err}</Notice> : null}
      <Button title="İptal Et" variant="danger" onPress={submit} loading={busy} />
      <Button title="Vazgeç" variant="secondary" onPress={() => setOpen(false)} />
    </Card>
  );
}
