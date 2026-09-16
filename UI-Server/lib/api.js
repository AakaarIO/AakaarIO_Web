// lib/api.js
// Central place for the backend base URL and endpoint paths.
//
// Vite exposed these as import.meta.env.VITE_*; Next exposes them as
// process.env.NEXT_PUBLIC_*. Next inlines these at build time, so they must be
// referenced as full literal property accesses — never process.env[name].

export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8000';

export const ENDPOINTS = {
  signup: process.env.NEXT_PUBLIC_API_USER_SIGNUP || '/api/v1/app/user/auth/signup',
  login: process.env.NEXT_PUBLIC_API_USER_LOGIN || '/api/v1/app/user/auth/login',
  passwordChange: process.env.NEXT_PUBLIC_API_USER_PSWD_CHANGE || '',
  promptEntry: process.env.NEXT_PUBLIC_API_PROMPT_ENTRY || '/api/v1/app/design/generate-ui',
  designGenerate:
    process.env.NEXT_PUBLIC_API_USER_DESIGN_GENERATE || '/api/v1/app/design/generate',
  backendGenerate:
    process.env.NEXT_PUBLIC_API_BACKEND_GENERATE || '/api/v1/app/backend/generate',
  generateFull: process.env.NEXT_PUBLIC_API_GENERATE_FULL || '/api/v1/app/generate-full',
  feedback: process.env.NEXT_PUBLIC_API_FEEDBACK || '',
};

export const apiUrl = (path) => `${API_BASE}${path}`;

export function authHeaders(extra = {}) {
  const token =
    typeof window !== 'undefined' ? window.localStorage.getItem('authToken') : null;
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}
