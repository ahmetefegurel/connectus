import { Redirect } from "expo-router";
import { Loading } from "@/src/components/ui";
import { useAuth } from "@/src/lib/auth";

export default function Index() {
  const { loading, token } = useAuth();
  if (loading) return <Loading />;
  return <Redirect href={token ? "/products" : "/login"} />;
}
