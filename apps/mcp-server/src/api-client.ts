export class ApiClientError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = "ApiClientError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * Per-user HTTP client for Twiggy Commerce API.
 * Always forwards the caller's verified Bearer token and never logs tokens.
 */
export class TwiggyApiClient {
  private readonly baseUrl: string;
  private readonly bearerToken: string;

  constructor(baseUrl: string, bearerToken: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.bearerToken = bearerToken;
  }

  async request<T>(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    path: string,
    options: { query?: Record<string, string | number | boolean | undefined>; body?: unknown } = {},
  ): Promise<T> {
    const url = new URL(`${this.baseUrl}${path}`);
    if (options.query) {
      for (const [key, value] of Object.entries(options.query)) {
        if (value !== undefined && value !== "") {
          url.searchParams.set(key, String(value));
        }
      }
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.bearerToken}`,
      Accept: "application/json",
    };

    const init: RequestInit = {
      method,
      headers,
      signal: AbortSignal.timeout(15_000),
    };

    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(options.body);
    }

    let response: Response;
    try {
      response = await fetch(url, init);
    } catch {
      throw new ApiClientError(
        502,
        "COMMERCE_API_UNREACHABLE",
        "Twiggy Commerce API is currently unreachable.",
      );
    }

    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const errObj =
        payload && typeof payload === "object"
          ? (payload as { error?: unknown; message?: unknown })
          : {};
      const code =
        typeof errObj.error === "string" && errObj.error.length > 0
          ? errObj.error
          : `HTTP_${response.status}`;
      const message =
        typeof errObj.message === "string" && errObj.message.length > 0
          ? errObj.message
          : `Commerce API request failed with status ${response.status}.`;
      throw new ApiClientError(response.status, code, message);
    }

    return payload as T;
  }

  verifySession(): Promise<{ user: { id: string; email: string; diet: string; city: string; budget: number } }> {
    return this.request("GET", "/api/auth/me");
  }
}
