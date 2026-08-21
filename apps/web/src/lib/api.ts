const TOKEN_KEY = "mcos_access";

export type AuthUser = {
  id: string;
  email: string;
  organizationId: string | null;
  fullNameAr: string;
  fullNameEn: string;
  roles: string[];
  permissions: string[];
  homeClinic?: { id: string; nameAr: string; nameEn: string } | null;
  organization?: { id: string; nameAr: string; nameEn: string } | null;
};

export class ApiError extends Error {
  status: number;
  code?: string;
  matches?: unknown[];
  constructor(message: string, status: number, code?: string, matches?: unknown[]) {
    super(message);
    this.status = status;
    this.code = code;
    this.matches = matches;
  }
}

export function getToken() {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

export async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData)) headers.set("Content-Type", "application/json");
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let res = await fetch(`/api/v1${path}`, { ...init, headers, credentials: "include" });
  if (res.status === 401) {
    const refreshed = await fetch("/api/v1/auth/refresh", { method: "POST", credentials: "include" });
    if (refreshed.ok) {
      const data = await refreshed.json();
      setToken(data.accessToken);
      headers.set("Authorization", `Bearer ${data.accessToken}`);
      res = await fetch(`/api/v1${path}`, { ...init, headers, credentials: "include" });
    }
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({} as any));
    const payload = typeof body.message === "object" ? body.message : body;
    throw new ApiError(
      payload.message || body.message || `Request failed (${res.status})`,
      res.status,
      payload.code || body.code,
      payload.matches || body.matches,
    );
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export async function downloadFile(path: string, filename: string) {
  const headers = new Headers();
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  let res = await fetch(`/api/v1${path}`, { headers, credentials: "include" });
  if (res.status === 401) {
    const refreshed = await fetch("/api/v1/auth/refresh", { method: "POST", credentials: "include" });
    if (refreshed.ok) {
      const data = await refreshed.json();
      setToken(data.accessToken);
      headers.set("Authorization", `Bearer ${data.accessToken}`);
      res = await fetch(`/api/v1${path}`, { headers, credentials: "include" });
    }
  }
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
