# Production Deployment & Public Repository Guide

All production deployment manifests (`Dockerfile.api`, `Dockerfile.mcp`, `Dockerfile.web`, `docker-compose.prod.yml`, `render.yaml`) are prepared and ready to deploy.

## 1. Option A — One-Click Render Blueprint (HTTPS included)

1. Push this repository to a public GitHub repository (see checklist below).
2. In Render Dashboard, click **New → Blueprint** and select the repository.
3. Render reads [render.yaml](../render.yaml) and provisions:
   - `twiggy-genie-db` (PostgreSQL 16)
   - `twiggy-commerce-api` (auto-runs migrations on boot; `/health` checked)
   - `twiggy-mcp-server` (HTTPS `/mcp` Streamable HTTP endpoint)
   - `twiggy-web` (Next.js 15 frontend)
4. Fill in the `sync: false` environment variables in Render Dashboard:
   - On `twiggy-commerce-api`: `CORS_ALLOWED_ORIGINS`, `MCP_SERVER_URL`, `LLM_API_KEY`
   - On `twiggy-mcp-server`: `COMMERCE_API_BASE_URL`, `MCP_ALLOWED_ORIGINS`
   - On `twiggy-web`: `NEXT_PUBLIC_API_BASE_URL` (rebuild after setting)
5. Seed the official dataset once against the production DB:
   ```bash
   DATABASE_URL="<render-external-postgres-url>" npm run seed --workspace @twiggy/database
   ```

## 2. Option B — Production Docker Compose

```bash
cp .env.example .env
# Edit .env with strong POSTGRES_PASSWORD, JWT_SECRET (>= 32 chars), and LLM_API_KEY
docker compose -f docker-compose.prod.yml up --build -d
docker compose -f docker-compose.prod.yml exec api node packages/database/dist/seed.js
```

Place Caddy, Nginx, or Cloudflare in front of ports `3000`, `4000`, and `4100` to terminate TLS/HTTPS.

## 3. Required Production Environment Variables

| Service | Variable | Requirement |
| --- | --- | --- |
| `api` | `NODE_ENV` | `production` |
| `api` | `DATABASE_URL` | PostgreSQL 14+ connection URI |
| `api` | `JWT_SECRET` | **Mandatory**, random `>= 32` characters |
| `api` | `CORS_ALLOWED_ORIGINS` | Exact HTTPS frontend origin(s), no `*` |
| `api` | `COOKIE_SECURE` | `true` (enforces HTTPS cookies) |
| `api` | `EVAL_TOKEN_ENABLED` | `false` by default in prod; set `true` only with `EVAL_TOKEN_SECRET` |
| `api` | `EVAL_TOKEN_SECRET` | Required header value for `x-eval-secret` when eval endpoint enabled |
| `api` | `LLM_PROVIDER` / `LLM_API_KEY` | `openai` \| `gemini` \| `groq` \| `openrouter` \| `custom` |
| `api` | `MCP_SERVER_URL` | Public HTTPS URL ending in `/mcp` |
| `mcp-server` | `COMMERCE_API_BASE_URL` | HTTPS URL of Commerce API |
| `mcp-server` | `MCP_ALLOWED_ORIGINS` | Exact allowed browser origins (Web app + MCP Inspector) |
| `web` | `NEXT_PUBLIC_API_BASE_URL` | Public HTTPS URL of Commerce API (baked at build time) |

## 4. Security Controls Active in Production

- Argon2id password hashing + revocable PostgreSQL-backed JWT sessions
- SHA-256-hashed refresh tokens (`HttpOnly; Secure; SameSite=Lax`) and order confirmation IDs
- Strict CORS origin allowlists (wildcards stripped)
- Security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`)
- Per-IP sliding-window rate limits: `20/min` on `/api/auth/login` & `/api/auth/register`, `60/min` on `/api/eval/token`, `30/min` on `/api/agent/chat`
- TrustShield fail-closed diet, allergen, budget, `> ₹2,000` renewed approval, prompt-injection isolation, and secret-leak redaction

## 5. Post-Deploy Smoke Test

Run against any live deployment:

```bash
API_URL="https://<your-api-host>" \
MCP_URL="https://<your-mcp-host>/mcp" \
EVAL_SECRET="<your-eval-secret>" \
node scripts/smoke-test.mjs
```

## 6. Publishing to GitHub (Manual Checklist)

```bash
git init
git branch -M main
# Verify no .env or secret files are staged:
git status
git add .
git commit -m "Initial Twiggy Genie release (Phases 1-9)"
git remote add origin https://github.com/<your-username>/<repo-name>.git
git push -u origin main
```

**Never commit:** `.env`, API keys, `JWT_SECRET`, `DATABASE_URL` credentials, `*.pem`, `*.key`, or personal user data.
