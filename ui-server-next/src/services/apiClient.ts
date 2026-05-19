/**
 * Typed Axios client — every API call goes through here.
 * Agents and pages import from this file only. Never call fetch/axios directly.
 */
import axios, { AxiosInstance, AxiosError } from "axios";

const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export const api: AxiosInstance = axios.create({
  baseURL: BASE_URL,
  withCredentials: true,        // sends httpOnly cookies (auth)
  headers: { "Content-Type": "application/json" },
});

// ── Auto-attach bearer token from localStorage (dev fallback) ────
// Production: replace with httpOnly cookie flow via FastAPI /auth/refresh
api.interceptors.request.use((config) => {
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("access_token");
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  return config;
});

// ── Auto-refresh on 401 ──────────────────────────────────────────
api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    if (error.response?.status === 401 && typeof window !== "undefined") {
      // Clear stale token, redirect to login
      localStorage.removeItem("access_token");
      window.location.href = "/login";
    }
    return Promise.reject(error);
  }
);

// ─── Auth ────────────────────────────────────────────────────────

export interface SignupPayload {
  fullname: string;
  email: string;
  password: string;
}

export interface LoginPayload {
  email: string;
  password: string;
  remember_me: boolean;
}

export interface AuthResponse {
  token: string;
  uid: string;
}

export const authApi = {
  signup: (data: SignupPayload) =>
    api.post<AuthResponse>("/api/v1/app/user/auth/signup", data, {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    }),

  login: (data: LoginPayload) =>
    api.post<AuthResponse>("/api/v1/app/user/auth/login", data, {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    }),

  get2FAQr: (uid: string) =>
    api.get<{ data: string; twoFA_secret: string }>(`/api/v1/app/user/auth/2fa/${uid}`),

  verify2FA: (uid: string, code: string) =>
    api.post<{ statusText: string; redirect?: string }>(`/api/v1/app/user/auth/2fa/${uid}`, {
      code,
    }),
};

// ─── Projects / Generation ────────────────────────────────────────

export interface GeneratePayload {
  prompt: string;
  context?: unknown;
}

export interface GenerateResponse {
  task_id: string;
  project_id: string;
  status_url: string;
  blueprint_url: string;
  message: string;
}

export interface BlueprintResponse {
  state: string;
  blueprint: Record<string, unknown>;
  task_id: string;
  project_id: string;
}

export const projectsApi = {
  generate: (data: GeneratePayload) =>
    api.post<GenerateResponse>("/api/v1/app/design/generate", data),

  getBlueprint: (taskId: string) =>
    api.get<BlueprintResponse>(`/api/v1/app/design/blueprint/${taskId}`),

  // SSE URL — used by useGenerationStatus hook directly (not axios)
  statusUrl: (taskId: string) =>
    `${BASE_URL}/api/v1/app/design/status/${taskId}`,
};

// ─── Server health ────────────────────────────────────────────────
export const serverApi = {
  status: () => api.get<{ status: string }>("/api/status"),
};
