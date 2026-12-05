import { Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Loading, Notice, colors, styles } from "@/src/components/ui";
import { api, errorMessage } from "@/src/lib/api";
import { formatDate } from "@/src/lib/format";
import type { Message } from "@/src/lib/types";

/** MVP: 5 sn'de bir yenileme (polling). Faz 2: WebSocket / push bildirimi. */
const POLL_MS = 5000;

export default function ChatScreen() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const listRef = useRef<FlatList<Message>>(null);

  const load = useCallback(async () => {
    try {
      setMessages(await api.messages(id));
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [id]);

  // Ekran açıkken 5 sn'de bir yenile; ekrandan çıkınca dur
  useFocusEffect(
    useCallback(() => {
      void load();
      const timer = setInterval(() => void load(), POLL_MS);
      return () => clearInterval(timer);
    }, [load]),
  );

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      const res = await api.sendMessage(id, body);
      setText("");
      // İletişim bilgisi tespit edilirse API mesajı maskeler ve uyarı döner — kullanıcıya gösterilmeli
      setWarning(res.warning ?? null);
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={90}>
      <Stack.Screen options={{ title: name || "Mesajlar" }} />
      {messages === null && !error ? (
        <Loading />
      ) : (
        <FlatList
          ref={listRef}
          data={messages ?? []}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ padding: 12, gap: 8 }}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
          ListHeaderComponent={error ? <Notice kind="error">{error}</Notice> : undefined}
          renderItem={({ item: m }) => (
            <View style={[s.bubble, m.mine ? s.mine : s.theirs]}>
              <Text style={[s.text, m.mine && { color: "#FFFFFF" }]}>{m.body}</Text>
              {m.masked && (
                <Text style={[s.meta, m.mine && s.metaMine]}>İletişim bilgisi gizlendi</Text>
              )}
              <Text style={[s.meta, m.mine && s.metaMine]}>{formatDate(m.createdAt)}</Text>
            </View>
          )}
        />
      )}
      {warning && (
        <View style={{ paddingHorizontal: 12 }}>
          <Notice kind="warning">{warning}</Notice>
        </View>
      )}
      <View style={s.composer}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Mesajınızı yazın"
          placeholderTextColor={colors.muted}
          multiline
          maxLength={4000}
          style={[styles.input, { flex: 1, maxHeight: 120 }]}
        />
        <Pressable
          accessibilityRole="button"
          onPress={() => void send()}
          disabled={sending || !text.trim()}
          style={[s.send, (sending || !text.trim()) && { opacity: 0.5 }]}
        >
          <Text style={s.sendText}>Gönder</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  bubble: { maxWidth: "85%", borderRadius: 14, padding: 12, gap: 4 },
  mine: { alignSelf: "flex-end", backgroundColor: colors.primary },
  theirs: { alignSelf: "flex-start", backgroundColor: colors.card },
  text: { fontSize: 17, color: colors.text, lineHeight: 23 },
  meta: { fontSize: 13, color: colors.muted },
  metaMine: { color: "#DBEAFE" },
  composer: {
    flexDirection: "row",
    gap: 8,
    padding: 12,
    alignItems: "flex-end",
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  send: {
    minHeight: 52,
    paddingHorizontal: 18,
    borderRadius: 10,
    backgroundColor: colors.primary,
    justifyContent: "center",
  },
  sendText: { color: "#FFFFFF", fontSize: 17, fontWeight: "700" },
});
