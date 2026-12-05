import { useState } from "react";
import { Alert, RefreshControl, ScrollView, Text } from "react-native";
import { VerificationBanner } from "@/src/components/VerificationBanner";
import { Button, Card, Loading, Notice, Row, SectionTitle, styles } from "@/src/components/ui";
import { API_URL, errorMessage } from "@/src/lib/api";
import { useAuth } from "@/src/lib/auth";

const SELLER_KIND_LABELS = { MANUFACTURER: "Üretici", WHOLESALER: "Toptancı" } as const;
const VERIFICATION_LABELS: Record<string, string> = {
  PENDING: "Doğrulama bekliyor",
  VERIFIED: "Doğrulandı",
  REJECTED: "Reddedildi",
};

export default function AccountScreen() {
  const { me, refreshMe, signOut } = useAuth();
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await refreshMe();
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setRefreshing(false);
    }
  };

  const confirmLogout = () =>
    Alert.alert("Çıkış yap", "Hesabınızdan çıkmak istediğinize emin misiniz?", [
      { text: "Vazgeç", style: "cancel" },
      { text: "Çıkış Yap", style: "destructive", onPress: () => void signOut() },
    ]);

  if (!me) {
    return (
      <ScrollView contentContainerStyle={styles.scrollContent} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
        {error ? <Notice kind="error">{error}</Notice> : <Loading />}
        <Button title="Çıkış Yap" variant="danger" onPress={confirmLogout} />
      </ScrollView>
    );
  }

  const { org, user } = me;
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.scrollContent}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
    >
      <VerificationBanner />
      {error ? <Notice kind="error">{error}</Notice> : null}

      <SectionTitle>Firma</SectionTitle>
      <Card>
        <Text style={styles.title}>{org.legalName}</Text>
        <Row label="Şehir" value={org.city} />
        <Row label="Satıcı tipi" value={org.sellerKind ? SELLER_KIND_LABELS[org.sellerKind] : "-"} />
        <Row label="Üretici rozeti" value={org.manufacturerBadge ? "Var" : "Yok"} />
        <Row label="Doğrulama" value={VERIFICATION_LABELS[org.verificationStatus] ?? org.verificationStatus} />
        <Row label="Tamamlanan sipariş" value={String(org.completedOrderCount)} />
      </Card>

      {!org.hasIban && (
        <Notice kind="warning">IBAN bilginiz eksik. Ödeme alabilmek için web panelinden firma adınıza kayıtlı IBAN ekleyin.</Notice>
      )}
      {org.hasIban && !org.hasPspAccount && (
        <Notice kind="info">Ödeme hesabınız açılıyor. Tamamlandığında hakedişleriniz otomatik aktarılacak.</Notice>
      )}

      <SectionTitle>Kullanıcı</SectionTitle>
      <Card>
        <Text style={styles.title}>{user.fullName}</Text>
        <Row label="E-posta" value={user.email} />
        <Row label="Yetki" value={user.role === "OWNER" ? "Firma sahibi" : user.role === "STAFF" ? "Çalışan" : user.role} />
      </Card>

      <Button title="Çıkış Yap" variant="danger" onPress={confirmLogout} style={{ marginTop: 12 }} />
      <Text style={[styles.muted, { textAlign: "center" }]}>Sunucu: {API_URL}</Text>
    </ScrollView>
  );
}
