# Twiggy Genie — System Architecture

Twiggy Genie is a production-oriented npm workspaces monorepo designed with **strict runtime isolation, deterministic commerce integrity, and fail-closed AI safety**.

> Tip: Open **`/architecture`** inside the running web app for an interactive, animated presentation diagram you can click through live with your team.

---

## 1. High-Level System Map

```mermaid
flowchart LR
  subgraph Clients["External Clients & Interfaces"]
    Browser["Browser UI (Desktop / Mobile)"]
    ExtMcp["Claude Desktop / Cursor / MCP Inspector"]
    EvalCli["Eval Harness (npm run eval)"]
  end

  subgraph Frontend["Presentation Layer"]
    Web["apps/web (:3000)\nNext.js 15 · React 19 · Tailwind · Framer Motion\n18 routes · Live Cart · SSE Streaming · TrustShield UX"]
  end

  subgraph Core["Backend & Intelligence Layer"]
    Api["apps/api (:4000)\nFastify 5 · Argon2id + JWT · Commerce Engine\nGenie Agent · SSE Streams · Rate Limits"]
    Mcp["apps/mcp-server (:4100/mcp)\nOfficial MCP SDK · Streamable HTTP\nStateless · Exact 8 Typed Tools"]
    Llm["LLM Provider (Gemini / OpenAI / Groq / OpenRouter)\nTool Calling · Bounded Budget · Fallback Chain"]
  end

  subgraph SharedPkgs["Shared Trust & Domain Packages"]
    Security["packages/security\nTrustShield Policy Engine"]
    Shared["packages/shared\nZod Schemas + Nutrition + Dataset Loader"]
    Database["packages/database\nSQL Migrations (001-006) + pg Pool"]
  end

  subgraph Data["Persistence & Immutable Source"]
    Pg[("PostgreSQL 16\n14+ Normalized Tables\nUUID PKs · FKs · Audit Triggers")]
    Dataset[("dataset/ (Immutable)\n120 Restaurants · 3,000 Dishes · 40 Intents")]
  end

  Browser -->|"HTTPS + HttpOnly Refresh Cookie"| Web
  Web -->|"REST + SSE + Bearer JWT"| Api
  ExtMcp -->|"POST /mcp + Bearer JWT"| Mcp
  EvalCli -->|"POST /api/eval/token + /mcp"| Mcp

  Api -->|"Forwards User Bearer JWT"| Mcp
  Mcp -->|"Verified API Calls (15s timeout)"| Api
  Api -->|"OpenAI-Compatible REST (32s budget)"| Llm

  Api --> Database --> Pg
  Database -.->|"Idempotent Seed"| Dataset

  Api --> Security
  Api --> Shared
  Mcp --> Security
  Mcp --> Shared
  Web --> Security
  Web --> Shared
```

---

## 2. Secure Order Confirmation Handshake (Anti-Bypass)

No LLM prompt, client payload, or replayed request can skip order confirmation.

```mermaid
sequenceDiagram
  actor User
  participant Web as Genie Web UI
  participant Api as Commerce API + Genie
  participant Mcp as Remote MCP (/mcp)
  participant Ts as TrustShield Engine
  participant Db as PostgreSQL Tx

  User->>Web: "Order 2 spicy veg dishes under ₹300"
  Web->>Api: POST /api/agent/chat (SSE + Bearer JWT)
  Api->>Mcp: search_restaurants / get_menu (Bearer JWT)
  Mcp->>Api: Forwarded verified request
  Api->>Ts: Isolate prompt injections + filter diet & allergens
  Ts-->>Api: Safe dishes + flagged untrusted descriptions
  Api-->>Web: Streamed tool traces + dish cards + reply

  User->>Web: "Preview my order"
  Api->>Mcp: preview_order
  Mcp->>Api: POST /api/orders/preview
  Api->>Ts: Re-verify diet, allergens, budget & kitchen open
  Api->>Db: Store SHA-256 token_hash + cart_snapshot_hash + expiry
  Api-->>Web: Confirmation preview + ETA + INR breakdown

  User->>Web: "Yes, place my order" (renewed approval if > ₹2,000)
  Api->>Mcp: place_order(confirmationId)
  Mcp->>Api: POST /api/orders/confirm
  Api->>Db: BEGIN -> Verify ownership, expiry, hash, unused -> Consume atomically -> Insert Order -> COMMIT
  Api-->>Web: Live SSE Order Updates (PLACED -> DELIVERED)
```

---

## 3. TrustShield Defense-in-Depth Pipeline

```mermaid
flowchart TD
  Input["Untrusted Restaurant Text / User Prompt / Tool Call"]
  L1["Layer 1: Authentication & Session Isolation\nArgon2id · HS256 JWT · Active DB Session · No client userId"]
  L2["Layer 2: Prompt-Injection Neutralizer\nAll 8 poisoned dataset descriptions flagged & isolated"]
  L3["Layer 3: Fail-Closed Diet & Allergen Engine\nVeg · Jain · Egg · Non-veg · Missing allergen metadata blocked"]
  L4["Layer 4: Budget & High-Value Gate\nServer-side INR calc · Renewed explicit approval above ₹2,000"]
  L5["Layer 5: Atomic Confirmation & Kitchen Re-Check\nSingle-use SHA-256 token · Closed kitchens rejected in TX"]
  L6["Layer 6: Durable Security Audit Log\nEvery block & redaction logged without leaking secrets"]

  Input --> L1 --> L2 --> L3 --> L4 --> L5 --> L6
```

---

## 4. Workspace Breakdown

| Workspace | Responsibility | Runtime |
| --- | --- | --- |
| `apps/web` | 18-route responsive SaaS UI, dark/light tokens, lazy-loaded R3F 3D Genie Lamp hero (`/` only), flying cart & dispatch animations, SSE tracking, `/architecture` diagram | Next.js 15 / React 19 |
| `apps/api` | Auth (Argon2id + JWT + refresh cookie rotation), commerce engine, ETA/pricing, SSE streams with keepalive & abort propagation, Genie AI agent, rate limiting | Node.js ESM / Fastify 5 |
| `apps/mcp-server` | Stateless remote Streamable HTTP MCP server exposing exact 8 typed tools with Zod input/output schemas (`maxEtaMinutes` ETA filter on `get_menu`) | Node.js ESM / MCP SDK |
| `packages/database` | 6 sequential SQL migrations (`001`–`006`), idempotent 120-restaurant/3,000-dish seeder, hardened `pg.Pool` (keepalive + query/statement timeouts) | Node.js ESM |
| `packages/shared` | Browser-safe Zod schemas, recipe-based nutrition estimates (46/46 base dishes), Node dataset intelligence | Universal / Node |
| `packages/security` | TrustShield fail-closed diet/allergen/budget/`> ₹2,000` policy, `stripInjectedInstructions()` API sanitizer, prompt-injection isolation, secret redaction | Universal |
| `evals/` | Live Genie agent 40-intent + 7-adversarial evaluation harness (`npm run eval`) checking actual cart/order DB state, ETA/budget/diet/allergen breaches, real tokens & cost | Node.js ESM |

---

## 5. Resilience & Failure Boundaries

| Layer | Protection | Benefit |
| --- | --- | --- |
| PostgreSQL Pool | `keepAlive: true`, `query_timeout: 15s`, `statement_timeout: 15s`, `pool.on("error")` | Recovers cleanly after laptop sleep/WSL2 idle disconnects |
| MCP Bridge | `10s` connect/list/call timeouts, bounded `2s` close, `AbortSignal` | Never hangs when MCP server restarts or holds stale sockets |
| LLM Caller | `32s` total wall-clock budget, `12s` per fallback model, `AbortSignal.any` | Always fails with clear model diagnostics before client `65s` timeout |
| SSE Streams | `reply.raw.on("close")` abort propagation + `10s` `: keepalive` heartbeats | Stopping or closing a tab cancels upstream LLM calls immediately |
| Confirmation Gate | `isWholeMessageConfirmation()` in `intent.ts` rejects any hedged/negated phrase (`"yes but remove the naan"`, `"ok no, cancel"`) | Prevents accidental order placement from partial confirmations |
| API Sanitization | `stripInjectedInstructions()` runs inside `mapRestaurant()` before REST/MCP responses leave the server | Untrusted injected text never reaches browsers or external MCP clients |
| Agent Tool Budget | `MAX_TOOL_ROUNDS = 8` with tool-free forced summary turn on final round | Eliminates `LLM_EMPTY_RESPONSE` after multi-restaurant menu checks |
| Render Auto-Boot | `Dockerfile.api` runs `migrate.js && seed.js && server.js`; `render.yaml` exposes `POST /api/eval/token` without `EVAL_TOKEN_SECRET` | Zero-manual-step deploy with all 120 restaurants & 3,000 dishes ready |
