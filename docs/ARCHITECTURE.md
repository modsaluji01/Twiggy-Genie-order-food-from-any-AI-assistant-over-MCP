# Architecture

Twiggy Genie is a full-stack npm workspaces monorepo with strict package, runtime, and security trust boundaries.

```mermaid
flowchart TD
  Client["Browser / Playwright / External MCP Client"]
  Web["apps/web (@twiggy/web) — Next.js 15 + Tailwind + Framer Motion"]
  Api["apps/api (@twiggy/api) — Fastify 5 + Auth + Commerce + Genie + Rate Limits"]
  Mcp["apps/mcp-server (@twiggy/mcp-server) — Streamable HTTP /mcp (8 tools)"]
  Pg[("PostgreSQL 16 (14 normalized tables + triggers)")]
  Llm["Configurable LLM Provider (OpenAI-compatible REST)"]

  Shared["packages/shared (Universal schemas) + /dataset loader"]
  Security["packages/security (TrustShield policy engine)"]
  Database["packages/database (Migrations + seed + pg Pool)"]

  Client --> Web
  Client --> Mcp
  Web --> Api
  Mcp -->|"Forwards Bearer JWT"| Api
  Api -->|"Calls /mcp over Streamable HTTP"| Mcp
  Api --> Llm
  Api --> Database --> Pg
  Api --> Security
  Api --> Shared
  Mcp --> Security
  Mcp --> Shared
  Web --> Security
  Web --> Shared
```

## Workspaces

| Workspace | Responsibility | Runtime |
| --- | --- | --- |
| `apps/web` | 14-route responsive SaaS UI, dark/light tokens, live cart drawer, SSE tracking, streaming Genie chat | Next.js 15 / Browser |
| `apps/api` | Auth (Argon2id + JWT + refresh rotation), commerce engine, ETA/pricing, SSE order stream, Genie AI agent, rate limiting | Node.js ESM / Fastify 5 |
| `apps/mcp-server` | Stateless remote Streamable HTTP MCP server exposing exact 8 typed tools | Node.js ESM / MCP SDK |
| `packages/database` | 5 sequential SQL migrations (`001`–`005`), idempotent 120-restaurant/3,000-dish seeder, `pg` client | Node.js ESM |
| `packages/shared` | Browser-safe Zod schemas (`@twiggy/shared`) + Node dataset intelligence (`@twiggy/shared/dataset`) | Universal / Node |
| `packages/security` | TrustShield fail-closed diet/allergen/budget/`> ₹2,000` policy, prompt-injection isolation, secret redaction | Universal |
| `evals/` | Automated 40-intent + 8-adversarial evaluation harness (`npm run eval`) | Node.js ESM |

## Core Trust Boundaries

1. **Identity derives strictly from verified JWT + active PostgreSQL session.** No MCP tool or mutation trusts client-supplied `userId`.
2. **Authoritative server pricing & availability.** Carts and orders read live prices and `is_open` status from PostgreSQL inside transactions.
3. **Fail-closed TrustShield enforcement.** Diet, allergen, budget, and `> ₹2,000` approval rules run on recommendation, cart add/update, preview, and order placement.
4. **Prompt-injection isolation.** Restaurant descriptions and menu text are untrusted external data — neutralized before entering LLM context and never executed.
5. **Single-use confirmation handshake.** `preview_order` stores only a SHA-256 `token_hash` and `cart_snapshot_hash`; `place_order` consumes it atomically inside a DB transaction.
