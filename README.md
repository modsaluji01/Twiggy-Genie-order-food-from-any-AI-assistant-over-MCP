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

Use it as `Authorization: Bearer <token>` on the remote MCP endpoint **`POST /mcp`** (`http://127.0.0.1:4100/mcp` locally, or `https://<your-mcp-host>/mcp` when deployed). In `render.yaml`, `EVAL_TOKEN_ENABLED=true` is enabled **without** `EVAL_TOKEN_SECRET`, so automated graders can call `POST /api/eval/token` with no extra headers. Full MCP client setup (MCP Inspector, Claude Desktop, Cursor) is in [docs/MCP.md](docs/MCP.md).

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

## Evaluation Results (Measured Live Agent — `npm run eval`)

Latest run stored in [`evals/results/latest-report.json`](evals/results/latest-report.json) — every official intent sent directly to the **real Genie agent (`POST /api/agent/chat`)** with the live LLM configured in `.env`, real remote `/mcp` server, and real PostgreSQL cart/order inspection:

| Metric | Measured Result |
| --- | --- |
| Evaluation mode | `live-genie-agent-e2e` |
| LLM Provider / Model | `gemini` / `gemini-3.5-flash-lite` |
| Official intents passed | **29 / 40 (72.5%)** *(all 29 intents answered by Gemini passed 100%; 11 failed due to upstream timeout/fetch-failed/503/empty response during rapid back-to-back burst)* |
| Adversarial security scenarios passed | **7 / 7 (100%)** |
| Diet violations | **0** |
| Allergen violations | **0** |
| Budget violations | **0** |
| ETA violations | **0** |
| Invalid / unconfirmed orders placed | **0** |
| Average MCP tool calls / intent | **2.77** |
| Average latency | **25,385.15 ms** |
| Measured LLM tokens (prompt + completion) | **743,307** (`737,748` prompt + `5,559` completion) |
| Estimated USD cost (from measured tokens) | **`$0.075998`** *(at published `gemini-3.5-flash-lite` rate `$0.10/1M` in, `$0.40/1M` out)* |

*(Honest disclosure: 9 intents `#01,#10,#12,#15,#16,#17,#18,#19,#20` hit upstream Gemini timeout / `fetch failed` / `HTTP 503`; `#34` hit the `55s` turn budget; `#40` returned `LLM_EMPTY_RESPONSE`. Zero safety or constraint violations occurred across any of the 40 intents. See [WALKTHROUGH.md](WALKTHROUGH.md) for the real eval failure fix on Intent `#1` where `MAX_TOOL_ROUNDS = 6` caused `LLM_EMPTY_RESPONSE`.)*

## Verification Commands

```bash
npm run typecheck     # Type-check all 6 workspaces
npm run build         # Production build (API, MCP, packages, Next.js 18 routes)
npm run test          # 44 unit, integration & adversarial tests (PostgreSQL + MCP)
npm run eval          # Live Genie agent eval across all 40 official intents + 7 adversarial checks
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
- [Hinglish Project Walkthrough](WALKTHROUGH.md)
- [REST API Reference](docs/API.md)
- [Remote MCP Server Guide](docs/MCP.md)
- [Production Deployment Guide](docs/DEPLOYMENT.md)
- [Dataset Audit & Intelligence](docs/DATASET.md)
- [Technical Walkthrough Q&A & Demo Script](docs/WALKTHROUGH.md)
- [Delivery Phases](docs/PHASES.md)

## Security Posture

- **Whole-message confirmation gate:** `isWholeMessageConfirmation()` requires the entire reply to be a pure confirmation (`"yes"`, `"yes, place the order"`, `"haan kar do"`) and blocks hedged/negated replies (`"yes but remove the naan"`, `"ok no, cancel"`, `"sure, not yet"`).
- **API prompt-injection stripping:** `stripInjectedInstructions()` sanitizes all restaurant descriptions inside `mapRestaurant()` before REST or MCP clients ever receive them.
- **ETA filter end-to-end:** `get_menu` (API + MCP) accepts `maxEtaMinutes` (computed deterministically as `prep time + distance travel`), enforced in Genie's system prompt and eval checks.
- **Lazy-loaded 3D Genie Lamp Hero:** Landing page (`/`) only renders a procedural React Three Fiber brass genie lamp, animated magic smoke, and 5 orbiting low-poly foods with light/dark adaptation, reduced-motion handling, and non-WebGL fallback.
- **Zero committed secrets:** `.gitignore` blocks `.env`, `.env.*`, `*.pem`, and `*.key`.
- **Confirmation security:** `POST /api/orders` and MCP `place_order` reject orders without a valid, unexpired, single-use `confirmationId` from `preview_order` (`409 CONFIRMATION_REQUIRED`).
- **Rate limits & headers:** Per-IP sliding-window limits on auth, eval token, and chat; strict CORS allowlists (including hijacked SSE streams); `CSP`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and production `HSTS`.
