import { Redirect } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { colors, Loading } from "@/src/components/ui";
import { useAuth } from "@/src/lib/auth";

export default function TabsLayout() {
  const { loading, token } = useAuth();
  if (loading) return <Loading />;
  if (!token) return <Redirect href="/login" />;

  return (
    <Tabs
      screenOptions={{
        headerTitleStyle: { fontSize: 20, fontWeight: "700" },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        // İkon paketi eklememek için yalnızca büyük etiket kullanıyoruz
        tabBarIcon: () => null,
        tabBarIconStyle: { display: "none" },
        tabBarLabelStyle: { fontSize: 16, fontWeight: "700" },
        tabBarStyle: { height: 64 },
      }}
    >
      <Tabs.Screen name="products" options={{ title: "Ürünlerim" }} />
      <Tabs.Screen name="orders" options={{ title: "Siparişler" }} />
      <Tabs.Screen name="messages" options={{ title: "Mesajlar" }} />
      <Tabs.Screen name="account" options={{ title: "Hesap" }} />
    </Tabs>
  );
}
