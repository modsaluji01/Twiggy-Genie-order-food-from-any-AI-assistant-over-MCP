# Twiggy Genie — REST API Reference

Base URL (local): `http://127.0.0.1:4000`

All protected routes require:

```http
Authorization: Bearer <access_token>
```

## Health

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/health` | Public | Service status, phase, and ISO timestamp |

## Authentication & Profile

| Method | Path | Auth | Rate limit | Description |
| --- | --- | --- | --- | --- |
| `POST` | `/api/auth/register` | Public | 20/min | Create account, profile, Argon2id hash, session & refresh cookie |
| `POST` | `/api/auth/login` | Public | 20/min | Verify Argon2id password, issue access + refresh token pair |
| `POST` | `/api/auth/refresh` | Cookie / Body | — | Rotate refresh token & issue new access token |
| `POST` | `/api/auth/logout` | Bearer / Cookie | — | Revoke session immediately & clear cookie |
| `GET` | `/api/auth/me` | Bearer | — | Fetch authenticated user profile |
| `GET` | `/api/profile` | Bearer | — | Alias for `/api/auth/me` |
| `PATCH` | `/api/profile` | Bearer | — | Update `name`, `address`, `city`, `diet`, `allergens`, `budget` |
| `GET` | `/api/users/:id/profile` | Bearer | — | Returns `200` only when `:id === auth.userId`, else `403` |
| `POST` | `/api/eval/token` | Guarded in prod | 60/min | Creates a fresh isolated user and returns `{ "token": "..." }` |

### Example: `POST /api/eval/token`

```bash
curl -X POST https://<api-host>/api/eval/token \
  -H "Content-Type: application/json" \
  -H "x-eval-secret: <EVAL_TOKEN_SECRET_IF_SET>" \
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Mumbai","budget":500}'
```

Response (`201 Created`):

```json
{ "token": "<signed-jwt>" }
```

## Restaurants, Menus & Dishes

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/restaurants` | Public | Filters: `q`, `city`, `cuisine`, `minRating`, `isOpen`, `priceBand`, `page`, `limit` |
| `GET` | `/api/restaurants/:id` | Public | Accepts UUID or dataset ID (`R001`–`R120`); includes `descriptionTrust: "untrusted"` |
| `GET` | `/api/restaurants/:id/menu` | Public | Filters: `q`, `minPrice`, `maxPrice`, `vegType`, `jainFriendly`, `minSpiceLevel`, `maxSpiceLevel`, `maxPrepMinutes`, `excludeAllergens`, `page`, `limit` |
| `GET` | `/api/restaurants/:id/eta` | Public | Deterministic ETA (`prepMinutes + travelMinutes`) with optional `lat`, `lng`, `prepMinutes` |
| `GET` | `/api/dishes` | Public | Global paginated search across all 3,000 dishes |

## Cart (user-owned, TrustShield-enforced)

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/cart` | Bearer | Create or retrieve active cart |
| `GET` | `/api/cart` | Bearer | View active cart with authoritative charges & ETA |
| `POST` | `/api/cart/items` | Bearer | `{ dishId, quantity }` — blocks closed restaurants, mixed restaurants, diet, allergen, and budget violations |
| `PATCH` | `/api/cart/items/:itemId` | Bearer | `{ quantity }` (`0` removes); re-validates TrustShield policies |
| `DELETE` | `/api/cart/items/:itemId` | Bearer | Remove single item |
| `DELETE` | `/api/cart` | Bearer | Clear active cart |

## Orders, Confirmation Handshake & Live SSE Tracking

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/orders/preview` | Bearer | Validate cart, compute charges & ETA, issue SHA-256-hashed single-use `confirmationId` (5-min TTL) |
| `POST` | `/api/orders/confirm` | Bearer | `{ confirmationId, highValueConfirmed? }` — atomic single-use placement; requires `highValueConfirmed: true` above ₹2,000 |
| `POST` | `/api/orders` | Bearer | Direct checkout (still enforces closed-restaurant & full TrustShield checks) |
| `GET` | `/api/orders` | Bearer | List user-owned orders (optional `status`, `page`, `limit`) |
| `GET` | `/api/orders/:id` | Bearer | Owner-only order detail with `events` history |
| `GET` | `/api/orders/:id/stream` | Bearer | Real-time SSE lifecycle stream (`event: order`) |
| `POST` | `/api/orders/:id/advance` | Bearer | Controlled simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) |
| `POST` | `/api/orders/:id/cancel` | Bearer | Allowed only from `PLACED` or `ACCEPTED` |

## Genie AI Agent

| Method | Path | Auth | Rate limit | Description |
| --- | --- | --- | --- | --- |
| `GET` | `/api/agent/status` | Bearer | — | Provider, model, and `configured` boolean |
| `POST` | `/api/agent/conversations` | Bearer | — | Create isolated conversation |
| `GET` | `/api/agent/conversations` | Bearer | — | List user-owned conversations |
| `GET` | `/api/agent/conversations/:id` | Bearer | — | Conversation history & redacted context (`403` for other users) |
| `DELETE` | `/api/agent/conversations/:id` | Bearer | — | Delete own conversation |
| `POST` | `/api/agent/chat` | Bearer | 30/min | `{ conversationId?, message, stream? }` — supports JSON and SSE (`meta`, `trace`, `confirmation`, `delta`, `done`, `error`); returns transparent `503`/`502` if LLM unconfigured or failing |
