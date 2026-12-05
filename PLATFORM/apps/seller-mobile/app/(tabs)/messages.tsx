import { router } from "expo-router";
import { FlatList, Pressable, RefreshControl, Text } from "react-native";
import { Card, EmptyState, Loading, Notice, styles } from "@/src/components/ui";
import { api } from "@/src/lib/api";
import { formatDate } from "@/src/lib/format";
import { useFocusData } from "@/src/lib/useAsync";

export default function ConversationsScreen() {
  const { data, error, loading, refreshing, reload } = useFocusData(api.conversations);
  if (loading && !data) return <Loading />;

  return (
    <FlatList
      style={styles.screen}
      data={data ?? []}
      keyExtractor={(c) => c.id}
      contentContainerStyle={styles.scrollContent}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void reload()} />}
      ListHeaderComponent={error ? <Notice kind="error">{error}</Notice> : undefined}
      ListEmptyComponent={error ? undefined : <EmptyState text="Henüz mesajınız yok. Alıcılar ürünleriniz hakkında soru sorduğunda burada görünür." />}
      renderItem={({ item: c }) => {
        const name = c.counterpart?.legalName ?? "Alıcı";
        return (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: "/messages/[id]", params: { id: c.id, name } })}
          >
            {({ pressed }) => (
              <Card style={pressed ? { opacity: 0.8 } : undefined}>
                <Text style={styles.title}>{name}</Text>
                <Text style={styles.muted}>Son mesaj: {formatDate(c.lastMessageAt ?? c.createdAt)}</Text>
              </Card>
            )}
          </Pressable>
        );
      }}
    />
  );
}
