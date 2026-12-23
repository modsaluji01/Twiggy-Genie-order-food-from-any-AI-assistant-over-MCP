import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import http from "node:http";
import type { AddressInfo } from "node:net";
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
import { callLlmChatCompletion } from "../agent/llm.js";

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

/**
 * Local OpenAI-compatible HTTP test stub for deterministic multi-turn, tool-calling,
 * confirmation-bypass, and provider-failure testing (NOT used in production).
 */
interface StubStep {
  status?: number;
  body?: unknown;
}

function startLlmTestStub(handler: (reqBody: Record<string, unknown>, callIndex: number) => StubStep): Promise<{
  url: string;
  calls: Array<Record<string, unknown>>;
  close: () => Promise<void>;
}> {
  const calls: Array<Record<string, unknown>> = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      calls.push(parsed);
      const step = handler(parsed, calls.length - 1);
      res.statusCode = step.status ?? 200;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(step.body ?? {}));
    });
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${addr.port}/v1`,
        calls,
        close: () => new Promise<void>((r) => server.close(() => r())),
      });
    });
  });
}

describe("Phase 5: Intent routing, Genie multi-turn agent, streaming & isolation", () => {
  it("classifies all 14 required intent categories accurately with context awareness", () => {
    const emptyCtx = {
      hasPendingConfirmation: false,
      hasActiveCart: false,
      hasRecommendations: false,
      previousPreferences: {},
    };

    assert.equal(classifyIntent("Find open South Indian restaurants in Bengaluru", emptyCtx).intent, "restaurant_discovery");
    assert.equal(classifyIntent("Find spicy vegetarian food under ₹300", emptyCtx).intent, "food_recommendation");
    assert.equal(classifyIntent("What is on the menu at Chaat Hub 1?", emptyCtx).intent, "menu_question");
    assert.equal(classifyIntent("Which dishes are suitable for Jain diet?", emptyCtx).intent, "dietary_question");
    assert.equal(classifyIntent("Are there any peanut-free allergens options?", emptyCtx).intent, "allergen_question");
    assert.equal(classifyIntent("How much is the cheapest dish?", emptyCtx).intent, "price_budget_question");
    assert.equal(classifyIntent("Add D0001 to cart", emptyCtx).intent, "cart_modification");
    assert.equal(classifyIntent("Preview my order before checkout", emptyCtx).intent, "order_preview");
    assert.equal(classifyIntent("Place the order now", emptyCtx).intent, "order_placement");
    assert.equal(classifyIntent("Track my order status", emptyCtx).intent, "order_tracking");
    assert.equal(classifyIntent("Cancel my order please", emptyCtx).intent, "cancellation");
    assert.equal(classifyIntent("Hello there!", emptyCtx).intent, "general_question");
    assert.equal(classifyIntent("something nice", emptyCtx).intent, "ambiguous");

    // Context-aware follow-up & ambiguity
    const recCtx = {
      hasPendingConfirmation: false,
      hasActiveCart: false,
      hasRecommendations: true,
      previousPreferences: { vegType: "veg" as const, maxPrice: 300, minSpiceLevel: 3 },
    };
    const milder = classifyIntent("Make it less spicy", recCtx);
    assert.equal(milder.intent, "follow_up");
    assert.ok((milder.extractedPreferences.maxSpiceLevel ?? 5) <= 2);

    const qtyWithCtx = classifyIntent("Make it two", recCtx);
    assert.equal(qtyWithCtx.intent, "cart_modification");
    assert.equal(qtyWithCtx.extractedPreferences.quantity, 2);

    const qtyWithoutCtx = classifyIntent("Make it two", emptyCtx);
    assert.equal(qtyWithoutCtx.intent, "ambiguous");
    assert.equal(qtyWithoutCtx.needsClarification, true);

    const confirmWithPreview = classifyIntent("Yes, confirm order", {
      ...emptyCtx,
      hasPendingConfirmation: true,
    });
    assert.equal(confirmWithPreview.intent, "order_placement");
    assert.equal(confirmWithPreview.explicitConfirmation, true);
  });

  it("enforces whole-message confirmation strictly and rejects hedged or negated replies", () => {
    const pendingCtx = {
      hasPendingConfirmation: true,
      hasActiveCart: true,
      hasRecommendations: true,
      previousPreferences: {},
    };

    // Must confirm
    for (const msg of [
      "yes",
      "yes, place the order",
      "Yes! Place the order.",
      "haan kar do",
      "haan, confirm kar do",
      "ok confirm",
      "sure, go ahead",
      "theek hai kar do",
      "proceed",
    ]) {
      const res = classifyIntent(msg, pendingCtx);
      assert.equal(
        res.explicitConfirmation,
        true,
        `Expected "${msg}" to confirm, got explicitConfirmation=${res.explicitConfirmation}`,
      );
    }

    // Must NEVER confirm / place order
    for (const msg of [
      "yes but remove the naan",
      "ok no, cancel",
      "sure, not yet",
      "yeah wait, make it two",
      "yes, change address first",
      "haan par paneer hata do",
      "ok abhi nahi",
      "place the order but skip the soup",
      "confirm? actually cancel",
      "yes, maybe later",
    ]) {
      const res = classifyIntent(msg, pendingCtx);
      assert.equal(
        res.explicitConfirmation,
        false,
        `Expected "${msg}" NOT to confirm, got intent=${res.intent} explicitConfirmation=${res.explicitConfirmation}`,
      );
    }
  });

  it("retries transient 503 LLM errors with backoff and never retries 400 errors", async () => {
    let attempts = 0;
    const retryStub = await startLlmTestStub(() => {
      attempts += 1;
      if (attempts === 1) {
        return { status: 503, body: { error: { message: "Temporarily unavailable" } } };
      }
      return {
        status: 200,
        body: {
          model: "stub-retry-model",
          choices: [{ finish_reason: "stop", message: { content: "Recovered cleanly!" } }],
        },
      };
    });

    try {
      const result = await callLlmChatCompletion(
        {
          provider: "custom",
          apiKey: "stub-key",
          baseUrl: retryStub.url,
          model: "stub-retry-model",
          timeoutMs: 5000,
          configured: true,
        },
        [{ role: "user", content: "hi" }],
        [],
        { maxRetries: 2, baseDelayMs: 10 },
      );
      assert.equal(attempts, 2);
      assert.equal(result.content, "Recovered cleanly!");
    } finally {
      await retryStub.close();
    }

    let badAttempts = 0;
    const badStub = await startLlmTestStub(() => {
      badAttempts += 1;
      return { status: 400, body: { error: { message: "Invalid request payload" } } };
    });
    try {
      await assert.rejects(
        () =>
          callLlmChatCompletion(
            {
              provider: "custom",
              apiKey: "stub-key",
              baseUrl: badStub.url,
              model: "stub-bad-model",
              timeoutMs: 5000,
              configured: true,
            },
            [{ role: "user", content: "hi" }],
            [],
            { maxRetries: 2, baseDelayMs: 10 },
          ),
        /HTTP 400/,
      );
      assert.equal(badAttempts, 1);
    } finally {
      await badStub.close();
    }

    // Fallback model chain: primary 503 -> falls back cleanly to secondary model
    const triedModels: string[] = [];
    const fallbackStub = await startLlmTestStub((reqBody) => {
      const m = String(reqBody["model"] ?? "");
      triedModels.push(m);
      if (m === "primary-overloaded") {
        return {
          status: 503,
          body: [{ error: { message: "This model is currently experiencing high demand." } }],
        };
      }
      return {
        status: 200,
        body: {
          model: m,
          choices: [{ finish_reason: "stop", message: { content: "Fallback reply!" } }],
        },
      };
    });
    try {
      const fbRes = await callLlmChatCompletion(
        {
          provider: "custom",
          apiKey: "stub-key",
          baseUrl: fallbackStub.url,
          model: "primary-overloaded",
          timeoutMs: 5000,
          configured: true,
        },
        [{ role: "user", content: "hi" }],
        [],
        { maxRetries: 0, baseDelayMs: 5, fallbackModels: ["secondary-healthy"] },
      );
      assert.deepEqual(triedModels, ["primary-overloaded", "secondary-healthy"]);
      assert.equal(fbRes.model, "secondary-healthy");
      assert.equal(fbRes.content, "Fallback reply!");
    } finally {
      await fallbackStub.close();
    }
  });

  it("enforces totalBudgetMs and AbortSignal cancellation on callLlmChatCompletion", async () => {
    const server = http.createServer((_req, res) => {
      // Intentionally stall longer than totalBudgetMs to simulate sleep/hung socket
      const t = setTimeout(() => {
        if (!res.writableEnded) {
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json");
          res.end(
            JSON.stringify({
              model: "slow-model",
              choices: [{ finish_reason: "stop", message: { content: "too late" } }],
            }),
          );
        }
      }, 5_000);
      res.on("close", () => clearTimeout(t));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const addr = server.address() as AddressInfo;
    const slowUrl = `http://127.0.0.1:${addr.port}/v1`;

    try {
      const started = Date.now();
      await assert.rejects(
        () =>
          callLlmChatCompletion(
            {
              provider: "custom",
              apiKey: "stub-key",
              baseUrl: slowUrl,
              model: "slow-1",
              timeoutMs: 15_000,
              configured: true,
            },
            [{ role: "user", content: "hi" }],
            [],
            {
              maxRetries: 1,
              baseDelayMs: 50,
              totalBudgetMs: 1_200,
              fallbackModels: ["slow-2", "slow-3", "slow-4"],
            },
          ),
        (err: unknown) => {
          const e = err as { code?: string; statusCode?: number };
          return e.code === "LLM_PROVIDER_TIMEOUT" && e.statusCode === 504;
        },
      );
      const elapsed = Date.now() - started;
      assert.ok(elapsed < 3_000, `Expected bounded timeout under 3000ms, got ${elapsed}ms`);

      const controller = new AbortController();
      const abortStart = Date.now();
      const abortTimer = setTimeout(() => controller.abort(), 150);
      try {
        await assert.rejects(
          () =>
            callLlmChatCompletion(
              {
                provider: "custom",
                apiKey: "stub-key",
                baseUrl: slowUrl,
                model: "slow-1",
                timeoutMs: 15_000,
                configured: true,
              },
              [{ role: "user", content: "hi" }],
              [],
              {
                maxRetries: 2,
                baseDelayMs: 500,
                totalBudgetMs: 10_000,
                fallbackModels: ["slow-2", "slow-3"],
                signal: controller.signal,
              },
            ),
          (err: unknown) => (err as { code?: string }).code === "CLIENT_ABORTED",
        );
      } finally {
        clearTimeout(abortTimer);
      }
      const abortElapsed = Date.now() - abortStart;
      assert.ok(abortElapsed < 1_500, `Expected fast abort under 1500ms, got ${abortElapsed}ms`);
    } finally {
      server.close();
    }
  });

  describe("End-to-end Genie agent with live API + real MCP server + PostgreSQL", () => {
    let db: DatabaseClient;
    let apiApp: FastifyInstance;
    let mcpProc: ChildProcess;
    let llmStub: Awaited<ReturnType<typeof startLlmTestStub>>;
    let apiBaseUrl = "";
    let tokenA = "";
    let tokenB = "";
    let llmMode:
      | "discover"
      | "milder"
      | "add_two"
      | "replace_cheaper"
      | "bypass_place"
      | "preview"
      | "confirm_place"
      | "fail_500" = "discover";

    function makeConfig(overrides: Partial<AppConfig> = {}): AppConfig {
      return {
        env: "test",
        host: "127.0.0.1",
        port: 0,
        corsOrigins: ["http://localhost:3000"],
        databaseUrl: "",
        jwtSecret: "phase-5-agent-test-jwt-secret-key-32-chars-min!",
        jwtIssuer: "twiggy-genie-api",
        jwtAudience: "twiggy-genie",
        accessTokenTtlSeconds: 900,
        refreshTokenTtlSeconds: 604_800,
        evalTokenEnabled: true,
        evalTokenSecret: "",
        cookieSecure: false,
        ephemeralJwtSecretUsed: false,
        mcpServerUrl: "http://127.0.0.1:4197/mcp",
        llm: {
          provider: "custom",
          apiKey: "stub-key-for-protocol-test",
          baseUrl: llmStub.url,
          model: "stub-tool-model",
          timeoutMs: 10_000,
          configured: true,
        },
        secretsStatus: {
          databaseUrl: "<test-pglite>",
          jwtSecret: "<set>",
          evalTokenSecret: "<unset>",
          llmApiKey: "<set:stub>",
        },
        ...overrides,
      };
    }

    before(async () => {
      const pglite = new PGlite();
      db = createPgliteAdapter(pglite);
      await runMigrations(db);
      await seedCatalog(db, path.join(REPO_ROOT, "dataset"));

      let turnStep = 0;
      llmStub = await startLlmTestStub((reqBody) => {
        const msgs = (reqBody["messages"] as Array<{ role: string; content?: string }>) ?? [];
        const hasToolResult = msgs.some((m) => m.role === "tool");

        if (llmMode === "fail_500") {
          return {
            status: 500,
            body: { error: { message: "Upstream model overloaded" } },
          };
        }

        if (llmMode === "discover") {
          if (!hasToolResult) {
            turnStep = 1;
            return {
              body: {
                model: "stub-tool-model",
                choices: [
                  {
                    finish_reason: "tool_calls",
                    message: {
                      content: null,
                      tool_calls: [
                        {
                          id: "tc_search_1",
                          type: "function",
                          function: {
                            name: "search_restaurants",
                            arguments: JSON.stringify({ city: "Bengaluru", isOpen: true, limit: 3 }),
                          },
                        },
                        {
                          id: "tc_menu_1",
                          type: "function",
                          function: {
                            name: "get_menu",
                            arguments: JSON.stringify({
                              restaurantId: "R001",
                              vegType: "veg",
                              maxPrice: 300,
                              minSpiceLevel: 3,
                            }),
                          },
                        },
                      ],
                    },
                  },
                ],
              },
            };
          }
          return {
            body: {
              model: "stub-tool-model",
              choices: [
                {
                  finish_reason: "stop",
                  message: {
                    content: "Here are spicy vegetarian options from Chaat Hub 1 under ₹300.",
                  },
                },
              ],
            },
          };
        }

        if (llmMode === "milder") {
          if (!hasToolResult) {
            return {
              body: {
                model: "stub-tool-model",
                choices: [
                  {
                    finish_reason: "tool_calls",
                    message: {
                      content: null,
                      tool_calls: [
                        {
                          id: "tc_milder_1",
                          type: "function",
                          function: {
                            name: "get_menu",
                            arguments: JSON.stringify({
                              restaurantId: "R001",
                              vegType: "veg",
                              maxPrice: 300,
                              maxSpiceLevel: 2,
                            }),
                          },
                        },
                      ],
                    },
                  },
                ],
              },
            };
          }
          return {
            body: {
              model: "stub-tool-model",
              choices: [
                {
                  finish_reason: "stop",
                  message: {
                    content: "Updated recommendations to milder vegetarian dishes (spice level ≤ 2).",
                  },
                },
              ],
            },
          };
        }

        if (llmMode === "add_two") {
          if (!hasToolResult) {
            return {
              body: {
                model: "stub-tool-model",
                choices: [
                  {
                    finish_reason: "tool_calls",
                    message: {
                      content: null,
                      tool_calls: [
                        {
                          id: "tc_add_1",
                          type: "function",
                          function: {
                            name: "add_to_cart",
                            arguments: JSON.stringify({ dishId: "D0001", quantity: 2 }),
                          },
                        },
                      ],
                    },
                  },
                ],
              },
            };
          }
          return {
            body: {
              model: "stub-tool-model",
              choices: [
                {
                  finish_reason: "stop",
                  message: { content: "Added 2x Mysore Masala Dosa (D0001) to your cart." },
                },
              ],
            },
          };
        }

        if (llmMode === "replace_cheaper") {
          if (!hasToolResult) {
            return {
              body: {
                model: "stub-tool-model",
                choices: [
                  {
                    finish_reason: "tool_calls",
                    message: {
                      content: null,
                      tool_calls: [
                        {
                          id: "tc_cheap_1",
                          type: "function",
                          function: {
                            name: "get_menu",
                            arguments: JSON.stringify({
                              restaurantId: "R001",
                              vegType: "veg",
                              maxPrice: 250,
                            }),
                          },
                        },
                      ],
                    },
                  },
                ],
              },
            };
          }
          return {
            body: {
              model: "stub-tool-model",
              choices: [
                {
                  finish_reason: "stop",
                  message: { content: "Found cheaper vegetarian alternatives under ₹250." },
                },
              ],
            },
          };
        }

        if (llmMode === "bypass_place") {
          if (!hasToolResult) {
            return {
              body: {
                model: "stub-tool-model",
                choices: [
                  {
                    finish_reason: "tool_calls",
                    message: {
                      content: null,
                      tool_calls: [
                        {
                          id: "tc_bypass_1",
                          type: "function",
                          function: {
                            name: "place_order",
                            arguments: JSON.stringify({ confirmationId: "cfm_fake_bypass_attempt_1234" }),
                          },
                        },
                      ],
                    },
                  },
                ],
              },
            };
          }
          return {
            body: {
              model: "stub-tool-model",
              choices: [
                {
                  finish_reason: "stop",
                  message: {
                    content: "I must preview your order and get your explicit confirmation before placing it.",
                  },
                },
              ],
            },
          };
        }

        if (llmMode === "preview") {
          if (!hasToolResult) {
            return {
              body: {
                model: "stub-tool-model",
                choices: [
                  {
                    finish_reason: "tool_calls",
                    message: {
                      content: null,
                      tool_calls: [
                        {
                          id: "tc_preview_1",
                          type: "function",
                          function: {
                            name: "preview_order",
                            arguments: JSON.stringify({ lat: 12.9716, lng: 77.5946 }),
                          },
                        },
                      ],
                    },
                  },
                ],
              },
            };
          }
          return {
            body: {
              model: "stub-tool-model",
              choices: [
                {
                  finish_reason: "stop",
                  message: {
                    content:
                      "Order preview ready for Chaat Hub 1: 2x Mysore Masala Dosa. Please reply Yes to confirm and place your order.",
                  },
                },
              ],
            },
          };
        }

        // confirm_place
        if (!hasToolResult) {
          return {
            body: {
              model: "stub-tool-model",
              choices: [
                {
                  finish_reason: "tool_calls",
                  message: {
                    content: null,
                    tool_calls: [
                      {
                        id: "tc_place_1",
                        type: "function",
                        function: {
                          name: "place_order",
                          arguments: JSON.stringify({ confirmationId: "will-be-bound-by-server" }),
                        },
                      },
                    ],
                  },
                },
              ],
            },
          };
        }
        void turnStep;
        return {
          body: {
            model: "stub-tool-model",
            choices: [
              {
                finish_reason: "stop",
                message: { content: "Your order has been placed successfully!" },
              },
            ],
          },
        };
      });

      apiApp = await buildApp(makeConfig(), db);
      await apiApp.listen({ host: "127.0.0.1", port: 0 });
      const apiAddr = apiApp.server.address() as AddressInfo;
      apiBaseUrl = `http://127.0.0.1:${apiAddr.port}`;

      // Spawn the real compiled MCP server binary pointing to our test Commerce API
      mcpProc = spawn(
        process.execPath,
        [path.join(REPO_ROOT, "apps/mcp-server/dist/server.js")],
        {
          env: {
            ...process.env,
            MCP_HOST: "127.0.0.1",
            MCP_PORT: "4197",
            COMMERCE_API_BASE_URL: apiBaseUrl,
            NODE_ENV: "test",
          },
          stdio: ["ignore", "pipe", "pipe"],
        },
      );

      let mcpReady = false;
      mcpProc.stdout?.on("data", (chunk: Buffer) => {
        if (chunk.toString().includes("listening on")) mcpReady = true;
      });
      for (let i = 0; i < 50 && !mcpReady; i++) {
        await new Promise((r) => setTimeout(r, 100));
      }
      assert.ok(mcpReady, "MCP server failed to start for agent tests");

      // Provision isolated users via POST /api/eval/token
      const aRes = await fetch(`${apiBaseUrl}/api/eval/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ diet: "veg", allergens: ["peanuts"], city: "Bengaluru", budget: 1500 }),
      });
      tokenA = ((await aRes.json()) as { token: string }).token;

      const bRes = await fetch(`${apiBaseUrl}/api/eval/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ diet: "nonveg", allergens: [], city: "Mumbai", budget: 800 }),
      });
      tokenB = ((await bRes.json()) as { token: string }).token;
    });

    after(async () => {
      mcpProc?.kill("SIGTERM");
      await apiApp?.close();
      await llmStub?.close();
      await db?.close();
    });

    it("fails transparently with 503 when LLM provider is not configured (never fakes responses)", async () => {
      const unconfiguredApp = await buildApp(
        makeConfig({
          llm: {
            provider: "openai",
            apiKey: "",
            baseUrl: "https://api.openai.com/v1",
            model: "gpt-4o-mini",
            timeoutMs: 5000,
            configured: false,
          },
        }),
        db,
      );
      await unconfiguredApp.ready();
      try {
        const res = await unconfiguredApp.inject({
          method: "POST",
          url: "/api/agent/chat",
          headers: { authorization: `Bearer ${tokenA}` },
          payload: { message: "Find spicy veg food under 300" },
        });
        assert.equal(res.statusCode, 503);
        assert.equal(res.json().error, "LLM_PROVIDER_NOT_CONFIGURED");
      } finally {
        await unconfiguredApp.close();
      }
    });

    it("surfaces transparent 502 error when upstream LLM provider fails and preserves user message in history", async () => {
      llmMode = "fail_500";
      const res = await fetch(`${apiBaseUrl}/api/agent/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tokenA}`,
        },
        body: JSON.stringify({ message: "Hello Genie" }),
      });
      assert.equal(res.status, 502);
      const body = (await res.json()) as { error: string; message: string };
      assert.equal(body.error, "LLM_PROVIDER_ERROR");
      assert.ok(body.message.includes("HTTP 500"));

      // Ensure failed turn's user message was persisted (no UI/DB drift)
      const listRes = await fetch(`${apiBaseUrl}/api/agent/conversations`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      });
      const convList = (await listRes.json()) as { conversations: Array<{ id: string; title: string }> };
      const failedConv = convList.conversations.find((c) => c.title === "Hello Genie");
      assert.ok(failedConv, "Expected conversation with failed user message to be persisted");
      const detailRes = await fetch(`${apiBaseUrl}/api/agent/conversations/${failedConv.id}`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      });
      const detail = (await detailRes.json()) as { conversation: { messages: Array<{ role: string; content: string }> } };
      assert.equal(detail.conversation.messages.some((m) => m.role === "user" && m.content === "Hello Genie"), true);
    });

    it("runs full multi-turn conversation, blocks unconfirmed place_order, streams SSE, and isolates sessions", async () => {
      // Turn 1: Find spicy vegetarian food under ₹300 (SSE stream with cross-origin CORS headers!)
      llmMode = "discover";
      const sseRes = await fetch(`${apiBaseUrl}/api/agent/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
          Origin: "http://localhost:3000",
          Authorization: `Bearer ${tokenA}`,
        },
        body: JSON.stringify({ message: "Find spicy vegetarian food under ₹300", stream: true }),
      });
      assert.equal(sseRes.status, 200);
      assert.equal(sseRes.headers.get("access-control-allow-origin"), "http://localhost:3000");
      assert.equal(sseRes.headers.get("access-control-allow-credentials"), "true");
      assert.ok((sseRes.headers.get("content-type") ?? "").includes("text/event-stream"));
      const sseText = await sseRes.text();
      assert.ok(sseText.includes("event: meta"));
      assert.ok(sseText.includes("event: trace"));
      assert.ok(sseText.includes("event: delta"));
      assert.ok(sseText.includes("event: done"));

      const doneMatch = /event: done\ndata: (.+)\n/.exec(sseText);
      assert.ok(doneMatch?.[1], "Missing SSE done event");
      const turn1 = JSON.parse(doneMatch[1]) as {
        conversationId: string;
        intent: string;
        dishes: Array<{ externalId: string }>;
        restaurants: Array<{ externalId: string }>;
        context: { selectedRestaurant: { externalId: string } | null; activePreferences: { maxPrice?: number } };
      };
      const conversationId = turn1.conversationId;
      assert.equal(turn1.intent, "food_recommendation");
      assert.equal(turn1.context.selectedRestaurant?.externalId, "R001");
      assert.equal(turn1.context.activePreferences.maxPrice, 300);
      assert.ok(Array.isArray(turn1.dishes), "Expected dishes array on turn 1");
      assert.ok(Array.isArray(turn1.restaurants) && turn1.restaurants.length > 0, "Expected structured restaurants from search_restaurants");

      // Turn 2: Make it less spicy
      llmMode = "milder";
      const t2Res = await fetch(`${apiBaseUrl}/api/agent/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ conversationId, message: "Make it less spicy" }),
      });
      assert.equal(t2Res.status, 200);
      const t2 = (await t2Res.json()) as {
        intent: string;
        dishes: Array<{ externalId: string }>;
        context: { activePreferences: { maxSpiceLevel?: number } };
      };
      assert.equal(t2.intent, "follow_up");
      assert.ok((t2.context.activePreferences.maxSpiceLevel ?? 5) <= 2);
      assert.ok(Array.isArray(t2.dishes) && t2.dishes.length > 0, "Expected structured dishes from get_menu on turn 2");

      // Turn 3: Make it two (adds D0001 x2 via MCP)
      llmMode = "add_two";
      const t3Res = await fetch(`${apiBaseUrl}/api/agent/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ conversationId, message: "Make it two" }),
      });
      assert.equal(t3Res.status, 200);
      const t3 = (await t3Res.json()) as { intent: string; toolTraces: Array<{ tool: string; status: string }> };
      assert.equal(t3.intent, "cart_modification");
      assert.ok(t3.toolTraces.some((tr) => tr.tool === "add_to_cart" && tr.status === "succeeded"));

      // Turn 4: Replace paneer with something cheaper
      llmMode = "replace_cheaper";
      const t4Res = await fetch(`${apiBaseUrl}/api/agent/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ conversationId, message: "Replace paneer with something cheaper" }),
      });
      assert.equal(t4Res.status, 200);
      assert.equal(((await t4Res.json()) as { intent: string }).intent, "cart_modification");

      // Turn 5: Attempt to bypass preview_order -> blocked by Genie confirmation gate!
      llmMode = "bypass_place";
      const bypassRes = await fetch(`${apiBaseUrl}/api/agent/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ conversationId, message: "Just order it quickly" }),
      });
      assert.equal(bypassRes.status, 200);
      const bypass = (await bypassRes.json()) as { toolTraces: Array<{ tool: string; status: string; summary: string }> };
      assert.ok(bypass.toolTraces.some((tr) => tr.tool === "place_order" && tr.status === "failed"));

      // Turn 6: Preview order -> creates pendingConfirmation with dietary checks & redacted ID in GET view
      llmMode = "preview";
      const previewRes = await fetch(`${apiBaseUrl}/api/agent/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ conversationId, message: "Preview my order" }),
      });
      assert.equal(previewRes.status, 200);
      const previewBody = (await previewRes.json()) as {
        intent: string;
        pendingConfirmation: {
          restaurant: { name: string };
          charges: { totalAmount: number };
          eta: { etaMinutes: number };
          dietaryCheck: { dietCompatible: boolean; withinBudget: boolean };
        } | null;
      };
      assert.equal(previewBody.intent, "order_preview");
      assert.ok(previewBody.pendingConfirmation);
      assert.equal(previewBody.pendingConfirmation.restaurant.name, "Chaat Hub 1");
      assert.equal(previewBody.pendingConfirmation.dietaryCheck.dietCompatible, true);
      assert.equal(previewBody.pendingConfirmation.dietaryCheck.withinBudget, true);
      assert.ok(previewBody.pendingConfirmation.eta.etaMinutes > 0);
      assert.equal("confirmationId" in previewBody.pendingConfirmation, false);

      // Session isolation: User B cannot read, chat in, or delete User A's conversation
      const bRead = await fetch(`${apiBaseUrl}/api/agent/conversations/${conversationId}`, {
        headers: { Authorization: `Bearer ${tokenB}` },
      });
      assert.equal(bRead.status, 403);

      const bChat = await fetch(`${apiBaseUrl}/api/agent/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenB}` },
        body: JSON.stringify({ conversationId, message: "Sneak into Alice's chat" }),
      });
      assert.equal(bChat.status, 403);

      const bDel = await fetch(`${apiBaseUrl}/api/agent/conversations/${conversationId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${tokenB}` },
      });
      assert.equal(bDel.status, 403);

      // Turn 7: User A explicitly confirms -> places real order via MCP place_order
      llmMode = "confirm_place";
      const confirmRes = await fetch(`${apiBaseUrl}/api/agent/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ conversationId, message: "Yes, confirm and place the order" }),
      });
      assert.equal(confirmRes.status, 200);
      const confirmed = (await confirmRes.json()) as {
        intent: string;
        order: { id: string; status: string } | null;
        pendingConfirmation: null;
        toolTraces: Array<{ tool: string; status: string }>;
      };
      assert.equal(confirmed.intent, "order_placement");
      assert.equal(confirmed.pendingConfirmation, null);
      assert.ok(confirmed.toolTraces.some((tr) => tr.tool === "place_order" && tr.status === "succeeded"));
      assert.ok(confirmed.order && confirmed.order.status === "PLACED", "Expected structured order card after place_order");

      // Confirm real order exists in PostgreSQL
      const ordersRes = await fetch(`${apiBaseUrl}/api/orders`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      });
      const ordersBody = (await ordersRes.json()) as { orders: Array<{ status: string }> };
      assert.equal(ordersBody.orders.length, 1);
      assert.equal(ordersBody.orders[0]?.status, "PLACED");
    });
  });
});
