/**
 * Public client-safe environment accessors.
 * Never read server secrets (DATABASE_URL, JWT_SECRET, LLM_API_KEY) here.
 */
export const WEB_PUBLIC_ENV = {
  apiBaseUrl: process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000",
} as const;
