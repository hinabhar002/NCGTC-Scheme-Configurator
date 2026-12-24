import { useCallback, useEffect, useState } from "react";
import type { AuthUser as ApiAuthUser } from "@workspace/api-client-react";

export type AuthUser = ApiAuthUser;

interface AuthState {
  user: AuthUser | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: () => void;
  logout: () => void;
}

function getBasePath(): string {
  return import.meta.env.BASE_URL.replace(/\/+$/, "") || "/";
}

export function useAuth(): AuthState {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    fetch("/api/auth/user", { credentials: "include" })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<{ user: AuthUser | null }>;
      })
      .then((result) => {
        if (!cancelled) {
          setUser(result.user ?? null);
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setUser(null);
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(() => {
    const basePath = getBasePath();
    window.location.href = `/api/login?returnTo=${encodeURIComponent(basePath)}`;
  }, []);

  const logout = useCallback(() => {
    const basePath = getBasePath();
    window.location.href = `/api/logout?returnTo=${encodeURIComponent(basePath)}`;
  }, []);

  return { user, isLoading, isAuthenticated: user !== null, login, logout };
}
