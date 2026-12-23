# Twiggy Genie — Remote MCP Server Guide

## Endpoint

- **Local:** `http://127.0.0.1:4100/mcp`
- **Production (HTTPS required):** `https://<your-mcp-host>/mcp`
- **Health probe:** `GET /health`
- **Transport:** Streamable HTTP (`@modelcontextprotocol/sdk`, stateless per-request)

## Creating a Bearer Token

Every `/mcp` request requires:

```http
Authorization: Bearer <TOKEN>
```

Tokens are issued by either:
- `POST /api/auth/login` (normal user account), **or**
- `POST /api/eval/token` (fresh isolated test user for automated clients / evaluations):

```bash
curl -X POST https://<your-api-host>/api/eval/token \
  -H "Content-Type: application/json" \
  -H "x-eval-secret: <EVAL_TOKEN_SECRET_IF_CONFIGURED>" \
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Bengaluru","budget":800}'
```

Response:

```json
{ "token": "<JWT>" }
```

## Available Tools (8)

1. `search_restaurants` — Filter restaurants by `q`, `city`, `cuisine`, `minRating`, `isOpen`, `priceBand`, `page`, `limit`. Descriptions carry `descriptionTrust: "untrusted"`.
2. `get_menu` — Retrieve dishes for a restaurant UUID or dataset ID (`R001`–`R120`) with diet/jain/spice/price/prep/allergen filters.
3. `add_to_cart` — Add dish UUID or dataset ID (`D0001`–`D3000`) to authenticated user's cart (TrustShield-enforced).
4. `view_cart` — Live cart with authoritative DB prices, INR charges, and deterministic ETA.
5. `preview_order` — Validates cart, computes total & ETA, sets `requiresHighValueApproval` when total > ₹2,000, and returns a single-use `confirmationId` (5-min TTL, SHA-256 hashed in PostgreSQL).
6. `place_order` — Requires `confirmationId` (and `highValueConfirmed: true` above ₹2,000). Verifies ownership, expiry, single-use, cart snapshot hash, live restaurant availability, and TrustShield rules atomically.
7. `track_order` — Returns status (`PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED` / `CANCELLED`), ETA, charges, and `events` history (owner only).
8. `cancel_order` — Cancels order in `PLACED` or `ACCEPTED` state only (owner only).

## Client Configuration

### MCP Inspector

```bash
npx @modelcontextprotocol/inspector
```

- **Transport Type:** `Streamable HTTP`
- **URL:** `https://<your-mcp-host>/mcp` (or `http://127.0.0.1:4100/mcp`)
- **Header:** `Authorization: Bearer <TOKEN>`

### Cursor (`.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://<your-mcp-host>/mcp",
      "headers": {
        "Authorization": "Bearer <TOKEN>"
      }
    }
  }
}
```

### Claude Desktop (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://<your-mcp-host>/mcp",
        "--header",
        "Authorization: Bearer <TOKEN>"
      ]
    }
  }
}
```

## Example JSON-RPC Tool Calls

### List tools

```bash
curl -X POST https://<your-mcp-host>/mcp \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

### Call `search_restaurants`

```bash
curl -X POST https://<your-mcp-host>/mcp \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{
    "jsonrpc":"2.0",
    "id":2,
    "method":"tools/call",
    "params":{
      "name":"search_restaurants",
      "arguments":{"city":"Bengaluru","isOpen":true,"limit":5}
    }
  }'
```

### Call `get_menu` on `R001`

```bash
curl -X POST https://<your-mcp-host>/mcp \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{
    "jsonrpc":"2.0",
    "id":3,
    "method":"tools/call",
    "params":{
      "name":"get_menu",
      "arguments":{"restaurantId":"R001","vegType":"veg","excludeAllergens":["peanut"],"limit":5}
    }
  }'
```
