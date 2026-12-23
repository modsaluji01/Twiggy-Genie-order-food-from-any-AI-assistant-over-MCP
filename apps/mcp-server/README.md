# Twiggy Genie MCP Server (`@twiggy/mcp-server`)

Remote **Streamable HTTP** MCP server implemented with the official `@modelcontextprotocol/sdk`.

- **MCP endpoint:** `POST /mcp` (stateless per-request Streamable HTTP)
- **Health endpoint:** `GET /health`
- **Authentication:** `Authorization: Bearer <token>` on every `/mcp` request (accepts JWTs from `/api/auth/login`, `/api/auth/register`, and `POST /api/eval/token`)

## Tools exposed (8)

1. `search_restaurants` — search by city, cuisine, name, rating, open status, price band (`descriptionTrust: "untrusted"`)
2. `get_menu` — menu & dish filters for a restaurant UUID or ID (`R001`–`R120`)
3. `add_to_cart` — add dish UUID or ID (`D0001`–`D3000`) to authenticated user's cart
4. `view_cart` — view cart with authoritative DB prices, deterministic charges, and ETA
5. `preview_order` — validate cart, compute final total + ETA, persist hashed single-use `confirmationId` (5-min TTL) bound to user + cart snapshot
6. `place_order` — atomically consume valid `confirmationId`, verify user ownership, expiry, live restaurant availability, and cart snapshot integrity before creating the order
7. `track_order` — view status, ETA, items, charges, and `order_events` history (owner only)
8. `cancel_order` — cancel order in `PLACED` or `ACCEPTED` state only (owner only)

No tool accepts a client-supplied `userId`. All identity derives strictly from the verified Bearer token.

## Local startup

```bash
# Terminal 1: Start Commerce API (requires PostgreSQL DATABASE_URL)
npm run dev:api

# Terminal 2: Start MCP Server
npm run dev:mcp
```

Generate a test bearer token:

```powershell
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:4000/api/eval/token" `
  -ContentType "application/json" `
  -Body '{"diet":"veg","allergens":["peanuts"],"city":"Bengaluru","budget":800}'
```

## Connecting with MCP Inspector

1. Launch MCP Inspector:
   ```bash
   npx @modelcontextprotocol/inspector
   ```
2. Set **Transport Type** to `Streamable HTTP`.
3. Set **URL** to `http://127.0.0.1:4100/mcp`.
4. Under **Authentication / Headers**, add:
   - Header Name: `Authorization`
   - Header Value: `Bearer <token-from-eval-or-login>`
5. Click **Connect** → **Tools** → **List Tools** to inspect all 8 schemas and execute calls.

## Connecting with Cursor (`~/.cursor/mcp.json` or `.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "http://127.0.0.1:4100/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_TOKEN>"
      }
    }
  }
}
```

## Connecting with Claude Desktop (`claude_desktop_config.json`)

Claude Desktop supports remote HTTP MCP servers via `mcp-remote` bridge:

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "http://127.0.0.1:4100/mcp",
        "--header",
        "Authorization: Bearer <YOUR_TOKEN>"
      ]
    }
  }
}
```

> Replace `<YOUR_TOKEN>` with a freshly issued token. Never commit tokens to version control.
