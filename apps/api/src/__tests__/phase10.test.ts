import assert from "node:assert/strict";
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
import { classifyIntent } from "../agent/intent.js";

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

function makeConfig(): AppConfig {
  return {
    env: "test",
    host: "127.0.0.1",
    port: 0,
    corsOrigins: ["http://localhost:3000"],
    databaseUrl: "",
    jwtSecret: "phase-10-unique-features-jwt-secret-32-chars-min!!",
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
      timeoutMs: 10_000,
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

describe("Phase 10: Hinglish Genie, Group Ordering, Preference Memory & Explainable Recs", () => {
  it("understands natural Hinglish phrases and extracts structured preferences", () => {
    const empty = {
      hasPendingConfirmation: false,
      hasActiveCart: false,
      hasRecommendations: false,
      previousPreferences: {},
    };

    const spicy = classifyIntent("Kuch spicy khana hai", empty);
    assert.equal(spicy.language, "hinglish");
    assert.equal(spicy.intent, "food_recommendation");
    assert.equal(spicy.extractedPreferences.minSpiceLevel, 3);

    const budgetVeg = classifyIntent("300 ke andar veg food dikhao", empty);
    assert.equal(budgetVeg.language, "hinglish");
    assert.equal(budgetVeg.intent, "food_recommendation");
    assert.equal(budgetVeg.extractedPreferences.maxPrice, 300);
    assert.equal(budgetVeg.extractedPreferences.vegType, "veg");

    const replace = classifyIntent("Isko replace kar do", empty);
    assert.equal(replace.language, "hinglish");
    assert.equal(replace.intent, "cart_modification");

    const usual = classifyIntent("Mere usual order jaisa kuch suggest karo", empty);
    assert.equal(usual.language, "hinglish");
    assert.equal(usual.usePreferenceMemory, true);
    assert.equal(usual.intent, "food_recommendation");

    const milder = classifyIntent("Thoda kam teekha banao", {
      ...empty,
      hasRecommendations: true,
      previousPreferences: { vegType: "veg", minSpiceLevel: 3 },
    });
    assert.equal(milder.intent, "follow_up");
    assert.ok((milder.extractedPreferences.maxSpiceLevel ?? 5) <= 2);

    const confirm = classifyIntent("Haan confirm kar do", {
      ...empty,
      hasPendingConfirmation: true,
    });
    assert.equal(confirm.intent, "order_placement");
    assert.equal(confirm.explicitConfirmation, true);

    const vague = classifyIntent("Kuch accha", empty);
    assert.equal(vague.intent, "ambiguous");
    assert.equal(vague.needsClarification, true);
  });

  describe("Group ordering, preference memory & explainable recommendations on PostgreSQL", () => {
    let db: DatabaseClient;
    let app: FastifyInstance;
    let hostToken = "";
    let friendToken = "";
    let outsiderToken = "";
    let jainDairyFreeDishId = "";
    let nonJainDishId = "";

    before(async () => {
      const pglite = new PGlite();
      db = createPgliteAdapter(pglite);
      await runMigrations(db);
      await seedCatalog(db, path.join(REPO_ROOT, "dataset"));
      app = await buildApp(makeConfig(), db);
      await app.ready();

      const mint = async (p: Record<string, unknown>) => {
        const r = await app.inject({ method: "POST", url: "/api/eval/token", payload: p });
        assert.equal(r.statusCode, 201);
        return r.json().token as string;
      };

      hostToken = await mint({ diet: "veg", allergens: ["peanuts"], city: "Bengaluru", budget: 2000 });
      friendToken = await mint({ diet: "jain", allergens: ["dairy"], city: "Bengaluru", budget: 1500 });
      outsiderToken = await mint({ diet: "nonveg", allergens: [], city: "Mumbai", budget: 1000 });

      // Pick real dishes from R001
      const jainRes = await db.query<{ external_id: string }>(
        `
        SELECT d.external_id FROM dishes d
        JOIN restaurants r ON r.id = d.restaurant_id
        WHERE r.external_id = 'R001' AND d.veg_type = 'veg' AND d.jain_friendly = TRUE
          AND NOT ('dairy' = ANY(d.allergens))
        ORDER BY d.external_id ASC LIMIT 1
        `,
      );
      jainDairyFreeDishId = jainRes.rows[0]?.external_id ?? "";

      const nonJainRes = await db.query<{ external_id: string }>(
        `
        SELECT d.external_id FROM dishes d
        JOIN restaurants r ON r.id = d.restaurant_id
        WHERE r.external_id = 'R001' AND d.jain_friendly = FALSE
        ORDER BY d.external_id ASC LIMIT 1
        `,
      );
      nonJainDishId = nonJainRes.rows[0]?.external_id ?? "";
      assert.ok(jainDairyFreeDishId && nonJainDishId);
    });

    after(async () => {
      await app.close();
      await db.close();
    });

    it("supports full group ordering with per-member TrustShield enforcement and host-only finalization", async () => {
      // Host creates group
      const createRes = await app.inject({
        method: "POST",
        url: "/api/groups",
        headers: { authorization: `Bearer ${hostToken}` },
        payload: { title: "Friday Team Lunch" },
      });
      assert.equal(createRes.statusCode, 201);
      const groupId = createRes.json().group.id;
      const inviteCode = createRes.json().group.inviteCode;
      assert.ok(inviteCode.startsWith("GRP-"));

      // Friend joins
      const joinRes = await app.inject({
        method: "POST",
        url: "/api/groups/join",
        headers: { authorization: `Bearer ${friendToken}` },
        payload: { inviteCode },
      });
      assert.equal(joinRes.statusCode, 200);
      assert.equal(joinRes.json().group.members.length, 2);

      // Outsider blocked from reading group
      const outsiderRead = await app.inject({
        method: "GET",
        url: `/api/groups/${groupId}`,
        headers: { authorization: `Bearer ${outsiderToken}` },
      });
      assert.equal(outsiderRead.statusCode, 403);

      // Friend (Jain + no dairy) blocked from adding non-Jain dish
      const blockedFriend = await app.inject({
        method: "POST",
        url: `/api/groups/${groupId}/items`,
        headers: { authorization: `Bearer ${friendToken}` },
        payload: { dishId: nonJainDishId, quantity: 1 },
      });
      assert.equal(blockedFriend.statusCode, 422);

      // Host adds veg dish D0001, friend adds Jain dairy-free dish from R001
      const hostAdd = await app.inject({
        method: "POST",
        url: `/api/groups/${groupId}/items`,
        headers: { authorization: `Bearer ${hostToken}` },
        payload: { dishId: "D0001", quantity: 1 },
      });
      assert.equal(hostAdd.statusCode, 201);

      const friendAdd = await app.inject({
        method: "POST",
        url: `/api/groups/${groupId}/items`,
        headers: { authorization: `Bearer ${friendToken}` },
        payload: { dishId: jainDairyFreeDishId, quantity: 1 },
      });
      assert.equal(friendAdd.statusCode, 201);
      assert.equal(friendAdd.json().group.allMembersCompliant, true);
      assert.equal(friendAdd.json().group.items.length, 2);

      // Non-host cannot finalize
      const nonHostFinalize = await app.inject({
        method: "POST",
        url: `/api/groups/${groupId}/finalize`,
        headers: { authorization: `Bearer ${friendToken}` },
        payload: {},
      });
      assert.equal(nonHostFinalize.statusCode, 403);

      // Host finalizes into real PLACED order
      const finalized = await app.inject({
        method: "POST",
        url: `/api/groups/${groupId}/finalize`,
        headers: { authorization: `Bearer ${hostToken}` },
        payload: { highValueConfirmed: false },
      });
      assert.equal(finalized.statusCode, 201);
      assert.equal(finalized.json().status, "PLACED");
      assert.ok(finalized.json().orderId);
    });

    it("manages preference memory (save, inspect with order history, delete) and generates explainable recommendations", async () => {
      // Save explicit preference
      const putRes = await app.inject({
        method: "PUT",
        url: "/api/preferences",
        headers: { authorization: `Bearer ${hostToken}` },
        payload: { key: "favorite_cuisine", value: "South Indian" },
      });
      assert.equal(putRes.statusCode, 200);
      assert.equal(putRes.json().savedPreferences.length, 1);
      assert.ok(putRes.json().orderHistorySignals.totalOrders >= 1);

      // Fetch smart explainable recommendations
      const recRes = await app.inject({
        method: "GET",
        url: "/api/recommendations?limit=5",
        headers: { authorization: `Bearer ${hostToken}` },
      });
      assert.equal(recRes.statusCode, 200);
      const recs = recRes.json();
      assert.ok(recs.recommendations.length > 0);
      assert.ok(recs.constraintsApplied.includes("diet=veg"));
      assert.ok(recs.recommendations[0].reasons.length > 0);
      assert.ok(recs.recommendations[0].etaExplanation.includes("prep +"));
      assert.ok(Array.isArray(recs.rejectedAlternatives));
      assert.ok(recs.context.weather.source === "open-meteo" || recs.context.weather.source === "unavailable");

      // Delete preference
      const delRes = await app.inject({
        method: "DELETE",
        url: "/api/preferences/favorite_cuisine",
        headers: { authorization: `Bearer ${hostToken}` },
      });
      assert.equal(delRes.statusCode, 200);
      assert.equal(delRes.json().savedPreferences.length, 0);
    });
  });
});
