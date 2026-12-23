import assert from "node:assert/strict";
import crypto from "node:crypto";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import type { FastifyInstance } from "fastify";
import {
  runMigrations,
  seedCatalog,
  type DatabaseClient,
  type QueryExecutor,
  type QueryResult,
} from "@twiggy/database";
import { buildApp } from "../app.js";
import type { AppConfig } from "../config.js";
import { signAccessToken } from "../auth/jwt.js";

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

function makeTestConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const jwtSecret = "test-jwt-secret-that-is-well-over-32-characters-long!";
  return {
    env: "test",
    host: "127.0.0.1",
    port: 0,
    corsOrigins: ["http://localhost:3000"],
    databaseUrl: "",
    jwtSecret,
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
    ...overrides,
  };
}

describe("Phase 2: PostgreSQL schema, seed, authentication & isolation", () => {
  let db: DatabaseClient;
  let app: FastifyInstance;
  let config: AppConfig;

  let userAToken = "";
  let userARefresh = "";
  let userAId = "";
  let userBToken = "";
  let userBId = "";

  before(async () => {
    const pglite = new PGlite();
    db = createPgliteAdapter(pglite);
    config = makeTestConfig();
    app = await buildApp(config, db);
    await app.ready();
  });

  after(async () => {
    await app.close();
    await db.close();
  });

  it("applies PostgreSQL migrations idempotently and creates all normalized tables", async () => {
    const first = await runMigrations(db);
    assert.deepEqual(first.applied, [
      "001_initial_schema.sql",
      "002_commerce_order_lifecycle.sql",
      "003_order_confirmation_handshake.sql",
      "004_agent_conversations.sql",
      "005_trustshield_high_value.sql",
      "006_phase10_features.sql",
    ]);

    const second = await runMigrations(db);
    assert.deepEqual(second.applied, []);
    assert.deepEqual(second.skipped, [
      "001_initial_schema.sql",
      "002_commerce_order_lifecycle.sql",
      "003_order_confirmation_handshake.sql",
      "004_agent_conversations.sql",
      "005_trustshield_high_value.sql",
      "006_phase10_features.sql",
    ]);

    const tablesRes = await db.query<{ table_name: string }>(
      `
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
      ORDER BY table_name
      `,
    );
    const tables = tablesRes.rows.map((r) => r.table_name);
    const required = [
      "audit_logs",
      "cart_items",
      "carts",
      "dishes",
      "order_confirmations",
      "order_events",
      "order_items",
      "orders",
      "restaurants",
      "user_addresses",
      "user_profiles",
      "user_sessions",
      "users",
    ];
    for (const table of required) {
      assert.ok(tables.includes(table), `Missing table: ${table}`);
    }
  });

  it("seeds 120 restaurants and 3,000 dishes idempotently from the official dataset", async () => {
    const firstSeed = await seedCatalog(db, path.join(REPO_ROOT, "dataset"));
    assert.equal(firstSeed.restaurants, 120);
    assert.equal(firstSeed.dishes, 3000);

    await seedCatalog(db, path.join(REPO_ROOT, "dataset"));

    const rCount = await db.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM restaurants");
    const dCount = await db.query<{ count: string }>("SELECT COUNT(*)::text AS count FROM dishes");
    assert.equal(rCount.rows[0]?.count, "120");
    assert.equal(dCount.rows[0]?.count, "3000");

    // Verify dataset external IDs preserved
    const r001 = await db.query<{ external_id: string }>(
      "SELECT external_id FROM restaurants WHERE external_id = 'R001'",
    );
    const d0001 = await db.query<{ external_id: string }>(
      "SELECT external_id FROM dishes WHERE external_id = 'D0001'",
    );
    assert.equal(r001.rows[0]?.external_id, "R001");
    assert.equal(d0001.rows[0]?.external_id, "D0001");
  });

  it("preserves Phase 1 /health, CORS restriction, and security headers", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/health",
      headers: { origin: "http://localhost:3000" },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.status, "ok");
    assert.equal(body.phase, 10);
    assert.equal(res.headers["access-control-allow-origin"], "http://localhost:3000");
    assert.equal(res.headers["x-content-type-options"], "nosniff");
    assert.equal(res.headers["x-frame-options"], "DENY");
  });

  it("registers a user, hashes password with Argon2id, and never stores plain-text password", async () => {
    const plainPassword = "StrongPassword!123";
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: {
        name: "Alice Sharma",
        email: "Alice@Example.com",
        password: plainPassword,
        address: "12 MG Road",
        city: "Bengaluru",
        diet: "Jain",
        allergens: ["Peanuts", "DAIRY", "peanuts"],
        budget: 650,
      },
    });
    assert.equal(res.statusCode, 201);
    const body = res.json();
    assert.ok(body.accessToken);
    assert.ok(body.refreshToken);
    assert.equal(body.user.email, "alice@example.com");
    assert.equal(body.user.diet, "jain");
    assert.deepEqual(body.user.allergens, ["peanuts", "dairy"]);
    assert.equal(body.user.budget, 650);
    assert.equal(body.user.address.addressLine, "12 MG Road");
    assert.ok(String(res.headers["set-cookie"] ?? "").includes("HttpOnly"));

    userAToken = body.accessToken;
    userARefresh = body.refreshToken;
    userAId = body.user.id;

    // Verify Argon2id hash stored in PostgreSQL
    const dbUser = await db.query<{ password_hash: string }>(
      "SELECT password_hash FROM users WHERE id = $1",
      [userAId],
    );
    const storedHash = dbUser.rows[0]?.password_hash ?? "";
    assert.ok(storedHash.startsWith("$argon2id$"), `Expected Argon2id hash, got: ${storedHash.slice(0, 20)}`);
    assert.notEqual(storedHash, plainPassword);

    // Verify raw refresh token is NEVER stored in DB
    const dbSession = await db.query<{ refresh_token_hash: string }>(
      "SELECT refresh_token_hash FROM user_sessions WHERE user_id = $1",
      [userAId],
    );
    assert.notEqual(dbSession.rows[0]?.refresh_token_hash, userARefresh);
    assert.equal(dbSession.rows[0]?.refresh_token_hash.length, 64);
  });

  it("rejects duplicate email registration (case-insensitive) with 409", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: {
        name: "Alice Duplicate",
        email: "ALICE@example.com",
        password: "AnotherPassword!456",
        city: "Mumbai",
        diet: "veg",
        budget: 400,
      },
    });
    assert.equal(res.statusCode, 409);
  });

  it("rejects login with wrong password and unknown email", async () => {
    const wrongPw = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "alice@example.com", password: "WrongPassword!" },
    });
    assert.equal(wrongPw.statusCode, 401);

    const unknown = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "nobody@example.com", password: "StrongPassword!123" },
    });
    assert.equal(unknown.statusCode, 401);
  });

  it("logs in successfully with valid credentials", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "alice@example.com", password: "StrongPassword!123" },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.ok(body.accessToken);
    assert.ok(body.refreshToken);
    assert.equal(body.user.id, userAId);
  });

  it("rejects invalid and tampered tokens with 401", async () => {
    const noToken = await app.inject({ method: "GET", url: "/api/profile" });
    assert.equal(noToken.statusCode, 401);

    const garbage = await app.inject({
      method: "GET",
      url: "/api/profile",
      headers: { authorization: "Bearer not-a-real-jwt" },
    });
    assert.equal(garbage.statusCode, 401);

    const tampered = `${userAToken.slice(0, -4)}AAAA`;
    const badSig = await app.inject({
      method: "GET",
      url: "/api/profile",
      headers: { authorization: `Bearer ${tampered}` },
    });
    assert.equal(badSig.statusCode, 401);
  });

  it("rejects expired access tokens with 401", async () => {
    const { token: expired } = await signAccessToken(
      {
        userId: userAId,
        sessionId: crypto.randomUUID(),
        jti: crypto.randomUUID(),
        role: "customer",
        isEval: false,
      },
      config,
      { ttlSeconds: -10 },
    );

    const res = await app.inject({
      method: "GET",
      url: "/api/profile",
      headers: { authorization: `Bearer ${expired}` },
    });
    assert.equal(res.statusCode, 401);
  });

  it("rotates refresh tokens and blocks reuse of revoked refresh tokens", async () => {
    const refreshRes = await app.inject({
      method: "POST",
      url: "/api/auth/refresh",
      payload: { refreshToken: userARefresh },
    });
    assert.equal(refreshRes.statusCode, 200);
    const rotated = refreshRes.json();
    assert.ok(rotated.accessToken);
    assert.notEqual(rotated.refreshToken, userARefresh);

    // Reusing the old refresh token must fail
    const reuseRes = await app.inject({
      method: "POST",
      url: "/api/auth/refresh",
      payload: { refreshToken: userARefresh },
    });
    assert.equal(reuseRes.statusCode, 401);

    userAToken = rotated.accessToken;
    userARefresh = rotated.refreshToken;
  });

  it("updates authenticated user profile and ignores spoofed client user IDs", async () => {
    // Register User B first so we can try spoofing User B's ID
    const resB = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: {
        name: "Bob Verma",
        email: "bob@example.com",
        password: "BobPassword!123",
        address: "99 Carter Road",
        city: "Mumbai",
        diet: "nonveg",
        allergens: ["shellfish"],
        budget: 900,
      },
    });
    assert.equal(resB.statusCode, 201);
    const bob = resB.json();
    userBToken = bob.accessToken;
    userBId = bob.user.id;

    // Attempt to update profile while passing Bob's ID & role=admin in body
    const patchRes = await app.inject({
      method: "PATCH",
      url: "/api/profile",
      headers: { authorization: `Bearer ${userAToken}` },
      payload: {
        userId: userBId,
        role: "admin",
        name: "Alice Updated",
        city: "Pune",
        diet: "eggetarian",
        allergens: ["gluten"],
        budget: 800,
        address: "44 FC Road",
      },
    });
    assert.equal(patchRes.statusCode, 200);
    const updated = patchRes.json().user;
    assert.equal(updated.id, userAId);
    assert.equal(updated.role, "customer");
    assert.equal(updated.name, "Alice Updated");
    assert.equal(updated.city, "Pune");
    assert.equal(updated.diet, "eggetarian");
    assert.deepEqual(updated.allergens, ["gluten"]);
    assert.equal(updated.budget, 800);
    assert.equal(updated.address.addressLine, "44 FC Road");

    // Confirm Bob's profile is completely untouched
    const bobProfile = await app.inject({
      method: "GET",
      url: "/api/profile",
      headers: { authorization: `Bearer ${userBToken}` },
    });
    assert.equal(bobProfile.statusCode, 200);
    assert.equal(bobProfile.json().user.name, "Bob Verma");
    assert.equal(bobProfile.json().user.city, "Mumbai");
    assert.equal(bobProfile.json().user.diet, "nonveg");
  });

  it("enforces strict cross-user data isolation on profile endpoints", async () => {
    const ownRes = await app.inject({
      method: "GET",
      url: `/api/users/${userAId}/profile`,
      headers: { authorization: `Bearer ${userAToken}` },
    });
    assert.equal(ownRes.statusCode, 200);
    assert.equal(ownRes.json().user.id, userAId);

    const otherRes = await app.inject({
      method: "GET",
      url: `/api/users/${userBId}/profile`,
      headers: { authorization: `Bearer ${userAToken}` },
    });
    assert.equal(otherRes.statusCode, 403);
  });

  it("creates fresh isolated users for POST /api/eval/token across all supported diets", async () => {
    const diets: Array<{ input: string; expected: string }> = [
      { input: "veg", expected: "veg" },
      { input: "nonveg", expected: "nonveg" },
      { input: "Jain", expected: "jain" },
      { input: "jain", expected: "jain" },
      { input: "eggetarian", expected: "eggetarian" },
    ];

    const seenIds = new Set<string>();

    for (const { input, expected } of diets) {
      const tokenRes = await app.inject({
        method: "POST",
        url: "/api/eval/token",
        payload: {
          diet: input,
          allergens: ["peanuts"],
          city: "Mumbai",
          budget: 500,
        },
      });
      assert.equal(tokenRes.statusCode, 201);
      const tokenBody = tokenRes.json();
      assert.deepEqual(Object.keys(tokenBody), ["token"]);
      assert.ok(typeof tokenBody.token === "string" && tokenBody.token.length > 20);

      // Token must work directly as Bearer token
      const meRes = await app.inject({
        method: "GET",
        url: "/api/profile",
        headers: { authorization: `Bearer ${tokenBody.token}` },
      });
      assert.equal(meRes.statusCode, 200);
      const user = meRes.json().user;
      assert.equal(user.diet, expected);
      assert.deepEqual(user.allergens, ["peanuts"]);
      assert.equal(user.city, "Mumbai");
      assert.equal(user.budget, 500);
      assert.equal(user.isEval, true);
      assert.equal(user.role, "eval");
      assert.ok(!seenIds.has(user.id), "Every /api/eval/token call must create a fresh user");
      seenIds.add(user.id);
    }
  });

  it("protects POST /api/eval/token in production when disabled or secret is required", async () => {
    const disabledProdApp = await buildApp(
      makeTestConfig({ env: "production", evalTokenEnabled: false }),
      db,
    );
    await disabledProdApp.ready();
    try {
      const res = await disabledProdApp.inject({
        method: "POST",
        url: "/api/eval/token",
        payload: { diet: "veg", allergens: [], city: "Delhi", budget: 400 },
      });
      assert.equal(res.statusCode, 403);
    } finally {
      await disabledProdApp.close();
    }

    const secretProdApp = await buildApp(
      makeTestConfig({
        env: "production",
        evalTokenEnabled: true,
        evalTokenSecret: "super-secret-eval-key-12345",
      }),
      db,
    );
    await secretProdApp.ready();
    try {
      const missing = await secretProdApp.inject({
        method: "POST",
        url: "/api/eval/token",
        payload: { diet: "veg", allergens: [], city: "Delhi", budget: 400 },
      });
      assert.equal(missing.statusCode, 401);

      const allowed = await secretProdApp.inject({
        method: "POST",
        url: "/api/eval/token",
        headers: { "x-eval-secret": "super-secret-eval-key-12345" },
        payload: { diet: "veg", allergens: [], city: "Delhi", budget: 400 },
      });
      assert.equal(allowed.statusCode, 201);
      assert.ok(allowed.json().token);
    } finally {
      await secretProdApp.close();
    }
  });

  it("revokes session immediately on logout (both access and refresh tokens stop working)", async () => {
    const logoutRes = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { authorization: `Bearer ${userAToken}` },
      payload: { refreshToken: userARefresh },
    });
    assert.equal(logoutRes.statusCode, 200);
    assert.equal(logoutRes.json().ok, true);

    const afterAccess = await app.inject({
      method: "GET",
      url: "/api/profile",
      headers: { authorization: `Bearer ${userAToken}` },
    });
    assert.equal(afterAccess.statusCode, 401);

    const afterRefresh = await app.inject({
      method: "POST",
      url: "/api/auth/refresh",
      payload: { refreshToken: userARefresh },
    });
    assert.equal(afterRefresh.statusCode, 401);
  });
});
