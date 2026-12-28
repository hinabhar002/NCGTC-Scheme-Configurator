const configuredApiBase = import.meta.env.VITE_API_BASE_URL?.trim();

export const API_BASE_PATH = configuredApiBase
  ? import.meta.env.DEV
    ? "/api"
    : configuredApiBase.replace(/\/+$/, "")
  : "/api";
