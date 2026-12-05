import * as SecureStore from "expo-secure-store";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError, setAuthToken, setUnauthorizedHandler } from "./api";
import type { Me } from "./types";

const TOKEN_KEY = "tedarikhub.token";

interface AuthState {
  /** Uygulama açılışında SecureStore'dan token okunurken true */
  loading: boolean;
  token: string | null;
  me: Me | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshMe: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [me, setMe] = useState<Me | null>(null);

  const signOut = useCallback(async () => {
    setAuthToken(null);
    setToken(null);
    setMe(null);
    await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => undefined);
  }, []);

  const refreshMe = useCallback(async () => {
    setMe(await api.me());
  }, []);

  // Açılışta kayıtlı oturumu geri yükle
  useEffect(() => {
    setUnauthorizedHandler(() => void signOut());
    (async () => {
      try {
        const saved = await SecureStore.getItemAsync(TOKEN_KEY);
        if (saved) {
          setAuthToken(saved);
          setToken(saved);
          try {
            setMe(await api.me());
          } catch (e) {
            // 401 ise handler zaten çıkış yaptırır; ağ hatasında oturumu koru
            if (e instanceof ApiError && e.status === 401) await signOut();
          }
        }
      } finally {
        setLoading(false);
      }
    })();
    return () => setUnauthorizedHandler(null);
  }, [signOut]);

  const signIn = useCallback(async (email: string, password: string) => {
    const res = await api.login(email.trim().toLowerCase(), password);
    if (res.orgType !== "SELLER") {
      throw new Error("Bu uygulama yalnızca satıcı (üretici/toptancı) hesapları içindir. Alıcı hesabıyla web sitesini kullanın.");
    }
    setAuthToken(res.token);
    const profile = await api.me();
    await SecureStore.setItemAsync(TOKEN_KEY, res.token);
    setMe(profile);
    setToken(res.token);
  }, []);

  const value = useMemo<AuthState>(
    () => ({ loading, token, me, signIn, signOut, refreshMe }),
    [loading, token, me, signIn, signOut, refreshMe],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth, AuthProvider içinde kullanılmalı");
  return ctx;
}
