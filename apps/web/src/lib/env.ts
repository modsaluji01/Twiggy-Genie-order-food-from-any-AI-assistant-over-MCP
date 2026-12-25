/**
 * Public client-safe environment accessors.
 * Never read server secrets (DATABASE_URL, JWT_SECRET, LLM_API_KEY) here.
 */
const rawApiBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();

export const WEB_PUBLIC_ENV = {
  apiBaseUrl:
    rawApiBaseUrl !== undefined
      ? rawApiBaseUrl.replace(/\/+$/, "")
      : process.env.NODE_ENV === "production"
        ? ""
        : "http://localhost:4000",
} as const;
