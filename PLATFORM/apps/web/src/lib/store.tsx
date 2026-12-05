"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, tokenStore } from "./api";

// ───────────── Oturum ─────────────
export interface Me {
  user: { id: string; email: string; fullName: string };
  org: { id: string; type: "BUYER" | "SELLER" | "PLATFORM"; legalName: string; verificationStatus: string; city: string; membershipTier?: string };
}

interface AuthCtx {
  me: Me | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  setToken: (t: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthCtx | null>(null);

// ───────────── Sepet (MVP: tarayıcıda) ─────────────
export interface CartLine {
  variantId: string;
  packs: number;
  productId: string;
  title: string;
  color: string;
  sellerId: string;
  sellerName: string;
  packLabel: string;
  moqPacks: number;
}

interface CartCtx {
  lines: CartLine[];
  setPacks: (line: CartLine, packs: number) => void;
  remove: (variantId: string) => void;
  clear: () => void;
}

const CartContext = createContext<CartCtx | null>(null);
const CART_KEY = "th_cart";

export function Providers({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [lines, setLines] = useState<CartLine[]>([]);

  const refresh = useCallback(async () => {
    if (!tokenStore.get()) {
      setMe(null);
      setLoading(false);
      return;
    }
    try {
      setMe(await api<Me>("/me"));
    } catch {
      setMe(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    try {
      setLines(JSON.parse(localStorage.getItem(CART_KEY) ?? "[]"));
    } catch {
      setLines([]);
    }
  }, [refresh]);

  const update = useCallback((fn: (prev: CartLine[]) => CartLine[]) => {
    setLines((prev) => {
      const next = fn(prev);
      localStorage.setItem(CART_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const auth = useMemo<AuthCtx>(
    () => ({
      me,
      loading,
      async login(email, password) {
        const r = await api<{ token: string }>("/auth/login", { body: { email, password } });
        tokenStore.set(r.token);
        await refresh();
      },
      async setToken(t) {
        tokenStore.set(t);
        await refresh();
      },
      logout() {
        tokenStore.clear();
        setMe(null);
      },
    }),
    [me, loading, refresh],
  );

  const cart = useMemo<CartCtx>(
    () => ({
      lines,
      // Fonksiyonel güncelleme: aynı render içinde art arda çağrılınca (ör. her renk için) önceki çağrıyı ezmesin
      setPacks(line, packs) {
        update((prev) => {
          const rest = prev.filter((l) => l.variantId !== line.variantId);
          return packs > 0 ? [...rest, { ...line, packs }] : rest;
        });
      },
      remove(variantId) {
        update((prev) => prev.filter((l) => l.variantId !== variantId));
      },
      clear() {
        update(() => []);
      },
    }),
    [lines, update],
  );

  return (
    <AuthContext.Provider value={auth}>
      <CartContext.Provider value={cart}>{children}</CartContext.Provider>
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const c = useContext(AuthContext);
  if (!c) throw new Error("Providers eksik");
  return c;
}

export function useCart() {
  const c = useContext(CartContext);
  if (!c) throw new Error("Providers eksik");
  return c;
}
