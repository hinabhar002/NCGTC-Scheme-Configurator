import { useCallback, useEffect, useState } from "react";
import type { AuthUser as ApiAuthUser } from "@workspace/api-client-react";

export type AuthUser = ApiAuthUser & {
  role: "super_admin" | "staff" | null;
  isSuperAdmin: boolean;
};

export type AuthMode = "local_roles" | "replit_oidc";

interface StaffCredentials {
  username: string;
  password: string;
}

interface BootstrapCredentials extends StaffCredentials {
  displayName: string;
  bootstrapToken: string;
}

interface AuthState {
  user: AuthUser | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  mode: AuthMode;
  setupRequired: boolean;
  bootstrapEnabled: boolean;
  bootstrapTokenRequired: boolean;
  login: () => void;
  loginWithPassword: (credentials: StaffCredentials) => Promise<void>;
  bootstrapSuperAdmin: (credentials: BootstrapCredentials) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

function getBasePath(): string {
  return import.meta.env.BASE_URL.replace(/\/+$/, "") || "/";
}

export function useAuth(): AuthState {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [mode, setMode] = useState<AuthMode>("replit_oidc");
  const [setupRequired, setSetupRequired] = useState(false);
  const [bootstrapEnabled, setBootstrapEnabled] = useState(false);
  const [bootstrapTokenRequired, setBootstrapTokenRequired] = useState(false);

  const refresh = useCallback(async () => {
    const [configResponse, userResponse] = await Promise.all([
      fetch("/api/auth/config", { credentials: "include" }),
      fetch("/api/auth/user", { credentials: "include" }),
    ]);
    if (configResponse.ok) {
      const config = await configResponse.json() as {
        mode?: AuthMode;
        setupRequired?: boolean;
        bootstrapEnabled?: boolean;
        bootstrapTokenRequired?: boolean;
      };
      setMode(config.mode === "local_roles" ? "local_roles" : "replit_oidc");
      setSetupRequired(Boolean(config.setupRequired));
      setBootstrapEnabled(Boolean(config.bootstrapEnabled));
      setBootstrapTokenRequired(Boolean(config.bootstrapTokenRequired));
    } else {
      setMode("replit_oidc");
      setSetupRequired(false);
      setBootstrapEnabled(false);
      setBootstrapTokenRequired(false);
    }
    if (!userResponse.ok) throw new Error(`Could not check sign-in status (HTTP ${userResponse.status}).`);
    const result = await userResponse.json() as { user: AuthUser | null };
    setUser(result.user ?? null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void refresh().catch(() => {
      if (!cancelled) setUser(null);
    }).finally(() => {
      if (!cancelled) setIsLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  const login = useCallback(() => {
    const basePath = getBasePath();
    window.location.href = `/api/login?returnTo=${encodeURIComponent(basePath)}`;
  }, []);

  const loginWithPassword = useCallback(async (credentials: StaffCredentials) => {
    const response = await fetch("/api/staff-auth/login", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(credentials),
    });
    const result = await response.json() as { error?: string };
    if (!response.ok) throw new Error(result.error || "Staff sign-in failed.");
    await refresh();
  }, [refresh]);

  const bootstrapSuperAdmin = useCallback(async (credentials: BootstrapCredentials) => {
    const response = await fetch("/api/staff-auth/bootstrap", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(credentials),
    });
    const result = await response.json() as { error?: string };
    if (!response.ok) throw new Error(result.error || "Initial Super Admin setup failed.");
    await refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    if (mode === "local_roles") {
      await fetch("/api/staff-auth/logout", { method: "POST", credentials: "include" });
      setUser(null);
      return;
    }
    const basePath = getBasePath();
    window.location.href = `/api/logout?returnTo=${encodeURIComponent(basePath)}`;
  }, [mode]);

  return {
    user,
    isLoading,
    isAuthenticated: user !== null,
    mode,
    setupRequired,
    bootstrapEnabled,
    bootstrapTokenRequired,
    login,
    loginWithPassword,
    bootstrapSuperAdmin,
    logout,
    refresh,
  };
}
