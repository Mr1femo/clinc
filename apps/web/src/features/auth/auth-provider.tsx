"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { usePathname, useRouter } from "@/i18n/routing";
import { api, AuthUser, clearToken, getToken, setToken } from "@/lib/api";

type Ctx = {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  has: (perm: string) => boolean;
  hasRole: (...roles: string[]) => boolean;
};

const AuthContext = createContext<Ctx | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    (async () => {
      try {
        if (!getToken()) {
          const refreshed = await fetch("/api/v1/auth/refresh", { method: "POST", credentials: "include" });
          if (refreshed.ok) {
            const data = await refreshed.json();
            setToken(data.accessToken);
          }
        }
        if (getToken()) {
          const me = await api<AuthUser>("/auth/me");
          setUser(me);
        }
      } catch {
        clearToken();
        setUser(null);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (loading) return;
    const isLogin = pathname.includes("/login");
    if (!user && !isLogin) router.replace("/login");
    if (user && isLogin) router.replace("/dashboard");
  }, [user, loading, pathname, router]);

  async function login(email: string, password: string) {
    const res = await api<{ accessToken: string; user: AuthUser }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setToken(res.accessToken);
    setUser(res.user);
    router.replace("/dashboard");
  }

  async function logout() {
    await api("/auth/logout", { method: "POST" }).catch(() => undefined);
    clearToken();
    setUser(null);
    router.replace("/login");
  }

  const value: Ctx = {
    user,
    loading,
    login,
    logout,
    has: (perm) => !!user && (user.roles.includes("SUPER_ADMIN") || user.permissions.includes(perm)),
    hasRole: (...roles) => !!user && roles.some((r) => user.roles.includes(r)),
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth");
  return ctx;
}
