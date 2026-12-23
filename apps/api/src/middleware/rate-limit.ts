import type { FastifyReply, FastifyRequest } from "fastify";

export interface RateLimitRule {
  name: string;
  maxRequests: number;
  windowMs: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * Lightweight zero-dependency per-IP sliding-window rate limiter.
 * Disabled automatically only when NODE_ENV === "test" or RATE_LIMIT_ENABLED === "false".
 */
export function createRateLimiter(rule: RateLimitRule, enabled: boolean = true) {
  const buckets = new Map<string, Bucket>();

  return async function enforceRateLimit(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    if (!enabled) return;

    const now = Date.now();
    // Periodically prune expired entries to prevent unbounded memory growth
    if (buckets.size > 5000) {
      for (const [key, bucket] of buckets.entries()) {
        if (bucket.resetAt <= now) buckets.delete(key);
      }
    }

    const clientIp = request.ip || "unknown";
    const key = `${rule.name}:${clientIp}`;
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + rule.windowMs });
      reply.header("X-RateLimit-Limit", String(rule.maxRequests));
      reply.header("X-RateLimit-Remaining", String(Math.max(0, rule.maxRequests - 1)));
      reply.header("X-RateLimit-Reset", String(Math.ceil((now + rule.windowMs) / 1000)));
      return;
    }

    existing.count += 1;
    const remaining = Math.max(0, rule.maxRequests - existing.count);
    const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));

    reply.header("X-RateLimit-Limit", String(rule.maxRequests));
    reply.header("X-RateLimit-Remaining", String(remaining));
    reply.header("X-RateLimit-Reset", String(Math.ceil(existing.resetAt / 1000)));

    if (existing.count > rule.maxRequests) {
      reply.header("Retry-After", String(retryAfterSec));
      await reply.code(429).send({
        error: "RATE_LIMIT_EXCEEDED",
        message: `Too many requests for ${rule.name}. Retry after ${retryAfterSec}s.`,
      });
    }
  };
}
