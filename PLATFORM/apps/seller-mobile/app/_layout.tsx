import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { colors } from "@/src/components/ui";
import { AuthProvider } from "@/src/lib/auth";

export default function RootLayout() {
  return (
    <AuthProvider>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerTitleStyle: { fontSize: 19, fontWeight: "700" },
          headerBackTitle: "Geri",
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="login" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="products/new" options={{ title: "Ürün Ekle" }} />
        <Stack.Screen name="orders/[id]" options={{ title: "Sipariş Detayı" }} />
        <Stack.Screen name="messages/[id]" options={{ title: "Mesajlar" }} />
      </Stack>
    </AuthProvider>
  );
}
