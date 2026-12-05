import { Redirect } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Field, Notice, colors, styles } from "@/src/components/ui";
import { errorMessage } from "@/src/lib/api";
import { useAuth } from "@/src/lib/auth";

export default function LoginScreen() {
  const { token, signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (token) return <Redirect href="/products" />;

  const submit = async () => {
    if (!email.trim() || !password) {
      setError("E-posta ve şifrenizi girin");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signIn(email, password);
      // Başarılıysa token değişir ve yukarıdaki Redirect devreye girer
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={[styles.scrollContent, { flexGrow: 1, justifyContent: "center" }]} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: "center", marginBottom: 24 }}>
            <Text style={{ fontSize: 32, fontWeight: "800", color: colors.primary }}>Al Götür</Text>
            <Text style={{ fontSize: 18, color: colors.muted, marginTop: 4 }}>Satıcı Uygulaması</Text>
          </View>
          <Field
            label="E-posta"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="username"
            placeholder="ornek@firma.com"
          />
          <Field
            label="Şifre"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="password"
            textContentType="password"
            onSubmitEditing={() => void submit()}
          />
          {error ? <Notice kind="error">{error}</Notice> : null}
          <Button title="Giriş Yap" onPress={() => void submit()} loading={busy} />
          <Text style={[styles.muted, { textAlign: "center", marginTop: 12 }]}>
            Hesabınız yok mu? Kayıt için web sitemizi kullanın veya saha ekibimizle görüşün.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
