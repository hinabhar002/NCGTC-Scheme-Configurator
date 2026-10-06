const configuredApiBase = import.meta.env.VITE_API_BASE_URL?.trim();

export const API_BASE_PATH = configuredApiBase
  ? configuredApiBase.replace(/\/+$/, "")
  : "/api";
