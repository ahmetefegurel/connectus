import { router } from "expo-router";
import { FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { statusLabel, statusTone } from "@/src/components/orderStatus";
import { Card, EmptyState, Loading, Notice, StatusBadge, styles } from "@/src/components/ui";
import { api } from "@/src/lib/api";
import { formatDate, formatTL } from "@/src/lib/format";
import { useFocusData } from "@/src/lib/useAsync";

export default function OrdersScreen() {
  const { data, error, loading, refreshing, reload } = useFocusData(api.sellerOrders);
  if (loading && !data) return <Loading />;
  const waiting = (data ?? []).filter((o) => o.status === "PAID_HELD").length;

  return (
    <FlatList
      style={styles.screen}
      data={data ?? []}
      keyExtractor={(o) => o.id}
      contentContainerStyle={styles.scrollContent}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload()} />}
      ListHeaderComponent={
        <View style={{ gap: 12 }}>
          {error ? <Notice kind="error">{error}</Notice> : null}
          {waiting > 0 && <Notice kind="warning">{waiting} sipariş kargolanmayı bekliyor.</Notice>}
        </View>
      }
      ListEmptyComponent={error ? undefined : <EmptyState text="Henüz siparişiniz yok." />}
      renderItem={({ item: o }) => (
        <Pressable accessibilityRole="button" onPress={() => router.push(`/orders/${o.id}`)}>
          {({ pressed }) => (
            <Card style={pressed ? { opacity: 0.8 } : undefined}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text style={styles.title}>#{o.orderNo}</Text>
                <StatusBadge label={statusLabel(o.status)} tone={statusTone(o.status)} />
              </View>
              <Text style={styles.body}>
                {o.counterpart ? `${o.counterpart.legalName} · ${o.counterpart.city}` : "Alıcı"}
              </Text>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={styles.muted}>{formatDate(o.createdAt)}</Text>
                <Text style={[styles.body, { fontWeight: "700" }]}>{formatTL(o.gross)}</Text>
              </View>
            </Card>
          )}
        </Pressable>
      )}
    />
  );
}
