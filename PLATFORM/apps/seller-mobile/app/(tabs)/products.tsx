import { router } from "expo-router";
import { useState } from "react";
import { Alert, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { VerificationBanner } from "@/src/components/VerificationBanner";
import { Button, Card, EmptyState, Loading, Notice, StatusBadge, colors, styles } from "@/src/components/ui";
import { api, errorMessage } from "@/src/lib/api";
import { formatDate, formatTL, formatVat, packLabel } from "@/src/lib/format";
import type { SellerProduct } from "@/src/lib/types";
import { useFocusData } from "@/src/lib/useAsync";

function minUnitPrice(p: SellerProduct): number | null {
  if (p.tiers.length === 0) return null;
  return Math.min(...p.tiers.map((t) => t.unitPrice));
}

function totalStock(p: SellerProduct): number {
  return p.variants.reduce((sum, v) => sum + v.stockPacks, 0);
}

function ProductCard({ p }: { p: SellerProduct }) {
  const price = minUnitPrice(p);
  const stock = totalStock(p);
  return (
    <Card>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
        <Text style={[styles.title, { flex: 1 }]} numberOfLines={2}>
          {p.title}
        </Text>
        {p.status !== "ACTIVE" && <StatusBadge label="Pasif" tone="warn" />}
      </View>
      <Text style={styles.body}>{packLabel(p)}</Text>
      <Text style={styles.body}>
        Adet fiyatı:{" "}
        <Text style={{ fontWeight: "700" }}>{price !== null ? `${formatTL(price)}'den başlayan` : "-"}</Text>
        <Text style={styles.muted}>
          {"  "}(KDV {formatVat(p.vatRate)} {p.vatIncluded ? "dahil" : "hariç"})
        </Text>
      </Text>
      <Text style={[styles.body, stock === 0 && { color: colors.danger, fontWeight: "700" }]}>
        Stok: {stock} paket {stock === 0 ? "— stok bitti" : ""}
      </Text>
      <Text style={styles.muted}>
        En az {p.moqPacks} paket · Renkler: {p.variants.map((v) => v.color).join(", ") || "-"}
      </Text>
      <Text style={styles.muted}>Son fiyat teyidi: {formatDate(p.priceConfirmedAt)}</Text>
    </Card>
  );
}

export default function ProductsScreen() {
  const { data, error, loading, refreshing, reload } = useFocusData(api.sellerProducts);
  const [confirming, setConfirming] = useState(false);

  const confirmPrices = async () => {
    setConfirming(true);
    try {
      const res = await api.confirmPrices();
      Alert.alert("Teşekkürler", `${res.confirmed} ürünün fiyat ve stoğu güncel olarak işaretlendi.`);
      void reload();
    } catch (e) {
      Alert.alert("Hata", errorMessage(e));
    } finally {
      setConfirming(false);
    }
  };

  if (loading && !data) return <Loading />;

  return (
    <View style={styles.screen}>
      <FlatList
        data={data ?? []}
        keyExtractor={(p) => p.id}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: 120 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload()} />}
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            <VerificationBanner />
            {error ? <Notice kind="error">{error}</Notice> : null}
            <Button
              title="Fiyatlarım güncel"
              variant="success"
              onPress={() => void confirmPrices()}
              loading={confirming}
              disabled={!data || data.length === 0}
            />
            <Text style={styles.muted}>
              Fiyat ve stoklarınız doğruysa haftada bir bu düğmeye basın. 30 gün teyit edilmeyen ürünler aramada geriye düşer.
            </Text>
          </View>
        }
        ListEmptyComponent={
          error ? undefined : <EmptyState text={"Henüz ürününüz yok.\nAşağıdaki \"Ürün Ekle\" düğmesiyle ilk ürününüzü ekleyin."} />
        }
        renderItem={({ item }) => <ProductCard p={item} />}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Ürün Ekle"
        onPress={() => router.push("/products/new")}
        style={({ pressed }) => [s.fab, pressed && { opacity: 0.85 }]}
      >
        <Text style={s.fabText}>+ Ürün Ekle</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  fab: {
    position: "absolute",
    right: 16,
    bottom: 20,
    minHeight: 60,
    paddingHorizontal: 24,
    borderRadius: 30,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    elevation: 4,
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
  fabText: { color: "#FFFFFF", fontSize: 19, fontWeight: "800" },
});
