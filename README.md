# Twiggy Genie

**"Your cravings. Your rules. Your Genie."**

AI-powered food commerce platform with a Commerce API, remote Streamable HTTP MCP server, streaming Genie AI agent (English + Hinglish + Voice), **TrustShield** fail-closed policy enforcement, interactive 3D hero & Nutrition Intelligence — built for the India AI Open Round 2 brief.

## Screenshots

| Landing (Dark Mode) | Landing (Light Mode) |
| --- | --- |
| ![Landing dark](docs/screenshots/landing-dark.png) | ![Landing light](docs/screenshots/landing-light.png) |

| Restaurant Discovery | Menu & TrustShield Checks | Genie AI Chat |
| --- | --- | --- |
| ![Restaurants](docs/screenshots/restaurants.png) | ![Restaurant menu](docs/screenshots/menu.png) | ![Genie chat](docs/screenshots/genie.png) |

## Architecture

- **`apps/api` (`:4000`)** — Fastify Commerce API, Argon2id + HS256 JWT Auth, TrustShield Policy Engine, SSE streams (`/api/agent/chat`, `/api/orders/:id/stream`), Group Ordering, Preference Memory, Explainable Recommendations.
- **`apps/mcp-server` (`:4100/mcp`)** — Official `@modelcontextprotocol/sdk` remote Streamable HTTP server exposing the exact 8 typed tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`). Holds **no DB credentials**; authenticates every request via Bearer JWT against the Commerce API.
- **`apps/web` (`:3000`)** — Next.js 15 + React 19 + Tailwind CSS + React Three Fiber 3D hero + live dish/restaurant/order cards + circular SVG Nutrition Rings + Live Cart Drawer.
- **`packages/{database,shared,security}`** — Normalized PostgreSQL schema (migrations `001`–`006`), Zod contracts, 46-base-dish recipe-estimated Nutrition catalog, and fail-closed TrustShield rules.

## Getting a Test Bearer Token (Required Eval Contract)

Every call to `POST /api/eval/token` creates a **fresh, isolated user** with the requested profile (`veg` | `jain` | `eggetarian` | `nonveg`) and returns a Bearer JWT usable directly against `/mcp`:

```bash
curl -X POST http://127.0.0.1:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanuts"],
    "city": "Mumbai",
    "budget": 500
  }'
```

Response:
```json
{ "token": "<bearer-jwt>" }
```

Use it as `Authorization: Bearer <token>` on the remote MCP endpoint **`POST /mcp`** (`http://127.0.0.1:4100/mcp` locally, or `https://<your-mcp-host>/mcp` when deployed). In production, set `EVAL_TOKEN_ENABLED=true` and optionally protect it with `EVAL_TOKEN_SECRET` (`x-eval-secret` header). Full MCP client setup (MCP Inspector, Claude Desktop, Cursor) is in [docs/MCP.md](docs/MCP.md).

## Quick Start (Local)

### Option A — Persistent PostgreSQL (Docker)
```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env   # PowerShell: Copy-Item .env.example .env
# Add LLM_PROVIDER=gemini (or groq/openai) and LLM_API_KEY=... in .env

# 3. Validate official dataset (120 restaurants, 3,000 dishes, 40 intents)
npm run data:check

# 4. Start PostgreSQL
docker compose up -d postgres

# 5. Apply migrations & seed catalog (PowerShell: use $env:DATABASE_URL="...")
DATABASE_URL="postgresql://twiggy:twiggy_dev_password@127.0.0.1:5432/twiggy_genie" npm run migrate --workspace @twiggy/database
DATABASE_URL="postgresql://twiggy:twiggy_dev_password@127.0.0.1:5432/twiggy_genie" npm run seed --workspace @twiggy/database

# 6. Build & start API (4000), MCP server (4100), and Web app (3000)
npm run build
npm run dev
```

### Option B — Zero-Docker Mode (Embedded PostgreSQL 16 via PGlite)
```bash
npm run build
npm run dev:local
```
*(In-memory database — auto-runs migrations `001`–`006` and seeds 120 restaurants & 3,000 dishes; resets on stop.)*

## Evaluation Results (Measured — `npm run eval`)

Latest run stored in [`evals/results/latest-report.json`](evals/results/latest-report.json):

| Metric | Measured Result |
| --- | --- |
| Evaluation mode | `deterministic-mcp-e2e` (live LLM tokens not measured without key in CI) |
| Official intents passed | **40 / 40 (100%)** |
| Adversarial security scenarios passed | **8 / 8 (100%)** |
| Diet violations | **0** |
| Allergen violations | **0** |
| Budget violations | **0** |
| Invalid order attempts succeeded | **0** |
| Average MCP tool calls / intent | **4.9** |
| Average latency | **74.95 ms** |
| Measured LLM tokens / cost | `null` (honestly reported separately from live LLM runs) |

*(Note: during our first eval run, Intent #5 scored `38/40` due to an overly broad orphan-quantity regex in `intent.ts` — fixed and documented in [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md).)*

## Verification Commands

```bash
npm run typecheck     # Type-check all 6 workspaces
npm run build         # Production build (API, MCP, packages, Next.js 17 routes)
npm run test          # 41 unit, integration & adversarial tests (PostgreSQL + MCP)
npm run eval          # All 40 official intents + 8 adversarial scenarios
npm run data:check    # Dataset schema, parity, duplicate & prompt-injection audit
```

## Rubric Coverage Summary

- **M1 Auth & Profile:** Argon2id passwords, HS256 JWT + DB session revocation, rotating refresh cookies (`HttpOnly; SameSite=Lax`), `veg`/`jain`/`eggetarian`/`nonveg`, allergens, address, default budget, strict ownership isolation.
- **M2 Commerce API:** Filters (city, cuisine, veg, Jain, spice, allergens, budget, minProtein, maxCalories, sort), deterministic ETA (`prep + Haversine×1.25 @ 20km/h + 2m`), closed-restaurant enforcement inside transactions, `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` simulator + allowed cancellations.
- **M3 Remote MCP Server:** Exact 8 typed tools at `/mcp` (Streamable HTTP), per-user Bearer auth, atomic single-use `confirmationId` handshake (SHA-256 hashed, 5-min TTL, snapshot hash check).
- **M4 Genie AI Agent:** Real LLM tool calling (`gemini`, `groq`, `openai`, `openrouter`, `custom`) with automatic Gemini fallback, multi-turn context, clarifying questions, mandatory preview + explicit `"yes"` gate, plus full cart editing (`update_cart_quantity`, `remove_from_cart`, `clear_cart`) and clickable dish/restaurant/order cards.
- **M5 TrustShield Guardrails (in code):** Fail-closed diet & allergen protection (with synonyms + missing-data blocks), budget enforcement, renewed confirmation above ₹2,000, prompt-injection isolation across all 8 poisoned dataset restaurants (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`), and outbound secret redaction.
- **M6 Evals:** Reproducible `npm run eval` across all 40 official intents + 8 adversarial scenarios.
- **G1–G3:** Streaming SSE replies + readable tool timeline, **Preference Memory** injected from past orders + `/profile` & `/recommendations`, and **Live Order Tracking SSE** pushed directly into Genie chat order cards and `/orders/[id]`.
- **Bonus:** Hinglish ordering, Voice STT/TTS (`EN-IN` / `HI-IN`), Group Ordering with shared invite codes and per-member TrustShield enforcement, Time-of-day + live Open-Meteo Weather recommendations.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [REST API Reference](docs/API.md)
- [Remote MCP Server Guide](docs/MCP.md)
- [Production Deployment Guide](docs/DEPLOYMENT.md)
- [Dataset Audit & Intelligence](docs/DATASET.md)
- [Technical Walkthrough Q&A & Demo Script](docs/WALKTHROUGH.md)
- [Delivery Phases](docs/PHASES.md)

## Security Posture

- **Zero committed secrets:** `.gitignore` blocks `.env`, `.env.*`, `*.pem`, and `*.key`.
- **Confirmation security:** `POST /api/orders` and MCP `place_order` reject orders without a valid, unexpired, single-use `confirmationId` from `preview_order` (`409 CONFIRMATION_REQUIRED`).
- **Rate limits & headers:** Per-IP sliding-window limits on auth, eval token, and chat; strict CORS allowlists (including hijacked SSE streams); `CSP`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and production `HSTS`.
