import assert from "node:assert/strict";
import crypto from "node:crypto";
import type http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { FastifyInstance } from "fastify";
import {
  runMigrations,
  seedCatalog,
  type DatabaseClient,
  type QueryExecutor,
  type QueryResult,
} from "@twiggy/database";
import { buildApp } from "@twiggy/api/dist/app.js";
import type { AppConfig } from "@twiggy/api/dist/config.js";
import { signAccessToken } from "@twiggy/api/dist/auth/jwt.js";
import { createMcpHttpServer } from "../http.js";
import { MCP_TOOL_NAMES } from "../tools.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../../..");

function createPgliteAdapter(pg: PGlite): DatabaseClient {
  const wrap = (runner: {
    query: (text: string, values?: unknown[]) => Promise<{ rows: unknown[]; affectedRows?: number }>;
    exec: (sql: string) => Promise<unknown>;
  }): QueryExecutor => ({
    async query<T = Record<string, unknown>>(
      text: string,
      values?: unknown[],
    ): Promise<QueryResult<T>> {
      const res = await runner.query(text, values);
      return {
        rows: res.rows as T[],
        rowCount: res.affectedRows ?? res.rows.length,
      };
    },
    async exec(sql: string): Promise<unknown> {
      return runner.exec(sql);
    },
  });

  return {
    ...wrap(pg),
    async transaction<T>(fn: (tx: QueryExecutor) => Promise<T>): Promise<T> {
      return pg.transaction(async (tx) => fn(wrap(tx)));
    },
    async close(): Promise<void> {
      await pg.close();
    },
  };
}

function makeApiConfig(): AppConfig {
  return {
    env: "test",
    host: "127.0.0.1",
    port: 0,
    corsOrigins: ["http://localhost:3000", "http://127.0.0.1:3000"],
    databaseUrl: "",
    jwtSecret: "phase-4-mcp-test-jwt-secret-key-at-least-32-chars!",
    jwtIssuer: "twiggy-genie-api",
    jwtAudience: "twiggy-genie",
    accessTokenTtlSeconds: 900,
    refreshTokenTtlSeconds: 604_800,
    evalTokenEnabled: true,
    evalTokenSecret: "",
    cookieSecure: false,
    ephemeralJwtSecretUsed: false,
    mcpServerUrl: "http://127.0.0.1:4100/mcp",
    llm: {
      provider: "openai",
      apiKey: "",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-mini",
      timeoutMs: 30_000,
      configured: false,
    },
    secretsStatus: {
      databaseUrl: "<test-pglite>",
      jwtSecret: "<set>",
      evalTokenSecret: "<unset>",
      llmApiKey: "<unset>",
    },
  };
}

async function createMcpClient(mcpUrl: string, token: string): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
  const client = new Client({ name: "twiggy-test-client", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

function parseToolText(result: unknown): Record<string, unknown> {
  const obj = result && typeof result === "object" ? (result as { content?: unknown }) : {};
  const content = Array.isArray(obj.content) ? obj.content : [];
  const first = content[0] as { type?: string; text?: string } | undefined;
  assert.ok(first && first.type === "text" && typeof first.text === "string");
  return JSON.parse(first.text) as Record<string, unknown>;
}

describe("Phase 4: Remote MCP Server (Streamable HTTP) & confirmation security", () => {
  let db: DatabaseClient;
  let apiApp: FastifyInstance;
  let apiConfig: AppConfig;
  let mcpServer: http.Server;
  let apiBaseUrl = "";
  let mcpUrl = "";

  let tokenA = "";
  let tokenB = "";
  let clientA: Client;
  let clientB: Client;

  before(async () => {
    const pglite = new PGlite();
    db = createPgliteAdapter(pglite);
    await runMigrations(db);
    await seedCatalog(db, path.join(REPO_ROOT, "dataset"));

    apiConfig = makeApiConfig();
    apiApp = await buildApp(apiConfig, db);
    await apiApp.listen({ host: "127.0.0.1", port: 0 });
    const apiAddr = apiApp.server.address() as AddressInfo;
    apiBaseUrl = `http://127.0.0.1:${apiAddr.port}`;

    mcpServer = createMcpHttpServer({
      env: "test",
      host: "127.0.0.1",
      port: 0,
      commerceApiBaseUrl: apiBaseUrl,
      allowedOrigins: ["http://localhost:6274", "http://127.0.0.1:6274"],
    });
    await new Promise<void>((resolve) => mcpServer.listen(0, "127.0.0.1", resolve));
    const mcpAddr = mcpServer.address() as AddressInfo;
    mcpUrl = `http://127.0.0.1:${mcpAddr.port}/mcp`;

    // Mint two real isolated user tokens via POST /api/eval/token
    const resA = await fetch(`${apiBaseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ diet: "veg", allergens: ["peanuts"], city: "Bengaluru", budget: 1200 }),
    });
    assert.equal(resA.status, 201);
    tokenA = ((await resA.json()) as { token: string }).token;

    const resB = await fetch(`${apiBaseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ diet: "nonveg", allergens: [], city: "Mumbai", budget: 1000 }),
    });
    assert.equal(resB.status, 201);
    tokenB = ((await resB.json()) as { token: string }).token;

    clientA = await createMcpClient(mcpUrl, tokenA);
    clientB = await createMcpClient(mcpUrl, tokenB);
  });

  after(async () => {
    await clientA?.close();
    await clientB?.close();
    await new Promise<void>((resolve) => mcpServer.close(() => resolve()));
    await apiApp.close();
    await db.close();
  });

  it("exposes /health with phase 4 metadata and all 8 tool names", async () => {
    const res = await fetch(`${mcpUrl.replace(/\/mcp$/, "/health")}`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      status: string;
      phase: number;
      endpoint: string;
      tools: string[];
    };
    assert.equal(body.status, "ok");
    assert.equal(body.phase, 4);
    assert.equal(body.endpoint, "/mcp");
    assert.deepEqual([...body.tools].sort(), [...MCP_TOOL_NAMES].sort());
  });

  it("rejects missing, invalid, expired bearer tokens and disallowed origins on /mcp", async () => {
    const missing = await fetch(mcpUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    assert.equal(missing.status, 401);

    const invalid = await fetch(mcpUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer totally-invalid-token",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    assert.equal(invalid.status, 401);

    const { token: expired } = await signAccessToken(
      {
        userId: crypto.randomUUID(),
        sessionId: crypto.randomUUID(),
        jti: crypto.randomUUID(),
        role: "eval",
        isEval: true,
      },
      apiConfig,
      { ttlSeconds: -10 },
    );
    const expiredRes = await fetch(mcpUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${expired}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    assert.equal(expiredRes.status, 401);

    const badOrigin = await fetch(mcpUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://attacker.example",
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    assert.equal(badOrigin.status, 403);
  });

  it("lists exactly the 8 required MCP tools with input/output schemas and no userId param", async () => {
    const list = await clientA.listTools();
    const names = list.tools.map((t) => t.name).sort();
    assert.deepEqual(names, [...MCP_TOOL_NAMES].sort());

    for (const tool of list.tools) {
      assert.ok(tool.description && tool.description.length > 10, `${tool.name} missing description`);
      assert.ok(tool.inputSchema, `${tool.name} missing inputSchema`);
      assert.ok(tool.outputSchema, `${tool.name} missing outputSchema`);
      const props = (tool.inputSchema as { properties?: Record<string, unknown> }).properties ?? {};
      assert.equal("userId" in props, false, `${tool.name} must never expose userId parameter`);
    }
  });

  it("executes search_restaurants, get_menu, add_to_cart, view_cart, and enforces cart isolation", async () => {
    const search = await clientA.callTool({
      name: "search_restaurants",
      arguments: { city: "Bengaluru", isOpen: true, limit: 5 },
    });
    assert.ok(!search.isError);
    const searchData = parseToolText(search) as {
      restaurants: Array<{ externalId: string; descriptionTrust: string }>;
    };
    assert.ok(searchData.restaurants.length > 0);
    assert.equal(searchData.restaurants[0]?.descriptionTrust, "untrusted");

    const menu = await clientA.callTool({
      name: "get_menu",
      arguments: { restaurantId: "R001", vegType: "veg", maxEtaMinutes: 60, lat: 12.9716, lng: 77.5946, limit: 5 },
    });
    assert.ok(!menu.isError);
    const menuData = parseToolText(menu) as { dishes: Array<{ externalId: string; vegType: string; etaMinutes?: number }> };
    assert.ok(menuData.dishes.length > 0);
    for (const dish of menuData.dishes) {
      assert.equal(dish.vegType, "veg");
      assert.ok(typeof dish.etaMinutes === "number" && dish.etaMinutes <= 60);
    }

    const tooFast = await clientA.callTool({
      name: "get_menu",
      arguments: { restaurantId: "R001", maxEtaMinutes: 5, lat: 12.9716, lng: 77.5946, limit: 5 },
    });
    assert.ok(!tooFast.isError);
    assert.equal((parseToolText(tooFast) as { dishes: unknown[] }).dishes.length, 0);

    const add = await clientA.callTool({
      name: "add_to_cart",
      arguments: { dishId: "D0001", quantity: 2 },
    });
    assert.ok(!add.isError);

    const viewA = await clientA.callTool({ name: "view_cart", arguments: {} });
    assert.ok(!viewA.isError);
    const cartA = (parseToolText(viewA) as { cart: { charges: { subtotal: number }; items: unknown[] } }).cart;
    assert.equal(cartA.items.length, 1);
    assert.equal(cartA.charges.subtotal, 686);

    // User B's cart is completely isolated and empty
    const viewB = await clientB.callTool({ name: "view_cart", arguments: {} });
    assert.ok(!viewB.isError);
    const cartB = (parseToolText(viewB) as { cart: { items: unknown[]; charges: { totalAmount: number } } }).cart;
    assert.equal(cartB.items.length, 0);
    assert.equal(cartB.charges.totalAmount, 0);
  });

  it("enforces confirmation handshake: invalid, cross-user, tampered cart, expired, and reused confirmations", async () => {
    // 1. Invalid confirmation ID
    const invalidConfirm = await clientA.callTool({
      name: "place_order",
      arguments: { confirmationId: "cfm_does_not_exist_1234567890" },
    });
    assert.equal(invalidConfirm.isError, true);
    assert.equal(parseToolText(invalidConfirm)["error"], "INVALID_CONFIRMATION_ID");

    // 2. Preview order for User A
    const preview1 = await clientA.callTool({
      name: "preview_order",
      arguments: { lat: 12.9716, lng: 77.5946 },
    });
    assert.ok(!preview1.isError);
    const previewData1 = (parseToolText(preview1) as {
      preview: { confirmationId: string; cartSnapshotHash: string; charges: { totalAmount: number } };
    }).preview;
    assert.ok(previewData1.confirmationId.startsWith("cfm_"));

    // Verify PostgreSQL stores only SHA-256 hash, NOT raw confirmationId
    const rawHashCheck = await db.query<{ token_hash: string }>(
      "SELECT token_hash FROM order_confirmations ORDER BY created_at DESC LIMIT 1",
    );
    assert.notEqual(rawHashCheck.rows[0]?.token_hash, previewData1.confirmationId);
    assert.equal(rawHashCheck.rows[0]?.token_hash.length, 64);

    // 3. Cross-user attempt: User B tries using User A's confirmationId
    const crossUser = await clientB.callTool({
      name: "place_order",
      arguments: { confirmationId: previewData1.confirmationId },
    });
    assert.equal(crossUser.isError, true);
    assert.equal(parseToolText(crossUser)["error"], "FORBIDDEN");

    // 4. Tampered cart after preview: User A modifies cart after preview_order
    await clientA.callTool({
      name: "add_to_cart",
      arguments: { dishId: "D0001", quantity: 1 },
    });
    const tampered = await clientA.callTool({
      name: "place_order",
      arguments: { confirmationId: previewData1.confirmationId },
    });
    assert.equal(tampered.isError, true);
    assert.equal(parseToolText(tampered)["error"], "CART_TAMPERED_AFTER_PREVIEW");

    // 5. Expired confirmation
    const preview2 = await clientA.callTool({
      name: "preview_order",
      arguments: { lat: 12.9716, lng: 77.5946 },
    });
    const conf2 = (parseToolText(preview2) as { preview: { confirmationId: string } }).preview.confirmationId;
    const hash2 = crypto.createHash("sha256").update(conf2).digest("hex");
    await db.query(
      "UPDATE order_confirmations SET expires_at = NOW() - INTERVAL '1 minute' WHERE token_hash = $1",
      [hash2],
    );
    const expiredRes = await clientA.callTool({
      name: "place_order",
      arguments: { confirmationId: conf2 },
    });
    assert.equal(expiredRes.isError, true);
    assert.equal(parseToolText(expiredRes)["error"], "CONFIRMATION_EXPIRED");

    // 6. Happy-path preview -> place_order
    const preview3 = await clientA.callTool({
      name: "preview_order",
      arguments: { lat: 12.9716, lng: 77.5946 },
    });
    const conf3 = (parseToolText(preview3) as { preview: { confirmationId: string } }).preview.confirmationId;
    const placed = await clientA.callTool({
      name: "place_order",
      arguments: { confirmationId: conf3 },
    });
    assert.ok(!placed.isError);
    const order = (parseToolText(placed) as { order: { id: string; status: string } }).order;
    assert.equal(order.status, "PLACED");

    // 7. Reused confirmation must fail
    const reused = await clientA.callTool({
      name: "place_order",
      arguments: { confirmationId: conf3 },
    });
    assert.equal(reused.isError, true);
    assert.equal(parseToolText(reused)["error"], "CONFIRMATION_ALREADY_USED");

    // 8. Cross-user track_order & cancel_order rejected
    const bTrack = await clientB.callTool({ name: "track_order", arguments: { orderId: order.id } });
    assert.equal(bTrack.isError, true);
    assert.equal(parseToolText(bTrack)["error"], "FORBIDDEN");

    const bCancel = await clientB.callTool({
      name: "cancel_order",
      arguments: { orderId: order.id, reason: "Unauthorized attempt" },
    });
    assert.equal(bCancel.isError, true);
    assert.equal(parseToolText(bCancel)["error"], "FORBIDDEN");

    // 9. Owner track_order & cancel_order succeed
    const aTrack = await clientA.callTool({ name: "track_order", arguments: { orderId: order.id } });
    assert.ok(!aTrack.isError);
    assert.equal((parseToolText(aTrack) as { order: { status: string } }).order.status, "PLACED");

    const aCancel = await clientA.callTool({
      name: "cancel_order",
      arguments: { orderId: order.id, reason: "Testing cancel via MCP" },
    });
    assert.ok(!aCancel.isError);
    assert.equal((parseToolText(aCancel) as { order: { status: string } }).order.status, "CANCELLED");
  });
});
