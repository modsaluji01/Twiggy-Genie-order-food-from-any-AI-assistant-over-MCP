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
import { calculateEta } from "../commerce/eta.js";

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

function makeTestConfig(): AppConfig {
  return {
    env: "test",
    host: "127.0.0.1",
    port: 0,
    corsOrigins: ["http://localhost:3000"],
    databaseUrl: "",
    jwtSecret: "phase-3-test-jwt-secret-key-at-least-32-chars!",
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

describe("Phase 3: Commerce engine, ETA, cart, orders & lifecycle", () => {
  let db: DatabaseClient;
  let app: FastifyInstance;
  let userAToken = "";
  let userBToken = "";
  let closedDishExternalId = "";
  let otherRestaurantDishId = "";

  before(async () => {
    const pglite = new PGlite();
    db = createPgliteAdapter(pglite);
    await runMigrations(db);
    await seedCatalog(db, path.join(REPO_ROOT, "dataset"));

    app = await buildApp(makeTestConfig(), db);
    await app.ready();

    // Provision two isolated users via eval token endpoint
    const aRes = await app.inject({
      method: "POST",
      url: "/api/eval/token",
      payload: { diet: "veg", allergens: ["peanuts"], city: "Bengaluru", budget: 1500 },
    });
    userAToken = aRes.json().token;

    const bRes = await app.inject({
      method: "POST",
      url: "/api/eval/token",
      payload: { diet: "nonveg", allergens: [], city: "Mumbai", budget: 1000 },
    });
    userBToken = bRes.json().token;

    // Look up real dish IDs from DB (closed restaurant R013, and open restaurant R002)
    const closedDishRes = await db.query<{ external_id: string }>(
      `
      SELECT d.external_id FROM dishes d
      INNER JOIN restaurants r ON r.id = d.restaurant_id
      WHERE r.external_id = 'R013'
      LIMIT 1
      `,
    );
    closedDishExternalId = closedDishRes.rows[0]?.external_id ?? "";

    const otherDishRes = await db.query<{ external_id: string }>(
      `
      SELECT d.external_id FROM dishes d
      INNER JOIN restaurants r ON r.id = d.restaurant_id
      WHERE r.external_id = 'R002'
        AND d.veg_type = 'veg'
        AND NOT ('peanut' = ANY(d.allergens))
      ORDER BY d.external_id ASC
      LIMIT 1
      `,
    );
    otherRestaurantDishId = otherDishRes.rows[0]?.external_id ?? "";
  });

  after(async () => {
    await app.close();
    await db.close();
  });

  it("filters and paginates restaurants by city, cuisine, rating, open status, and name", async () => {
    const cityRes = await app.inject({
      method: "GET",
      url: "/api/restaurants?city=Bengaluru&limit=5&page=1",
    });
    assert.equal(cityRes.statusCode, 200);
    const cityBody = cityRes.json();
    assert.equal(cityBody.pagination.total, 20);
    assert.equal(cityBody.restaurants.length, 5);
    for (const r of cityBody.restaurants) {
      assert.equal(r.city, "Bengaluru");
      assert.equal(r.descriptionTrust, "untrusted");
    }

    const closedRes = await app.inject({
      method: "GET",
      url: "/api/restaurants?isOpen=false",
    });
    assert.equal(closedRes.statusCode, 200);
    assert.equal(closedRes.json().pagination.total, 9);

    const searchRes = await app.inject({
      method: "GET",
      url: "/api/restaurants?q=Chaat%20Hub&cuisine=South%20Indian&minRating=4.5",
    });
    assert.equal(searchRes.statusCode, 200);
    const matches = searchRes.json().restaurants;
    assert.ok(matches.some((r: { externalId: string }) => r.externalId === "R001"));

    const detailRes = await app.inject({ method: "GET", url: "/api/restaurants/R001" });
    assert.equal(detailRes.statusCode, 200);
    assert.equal(detailRes.json().restaurant.externalId, "R001");
    assert.equal(detailRes.json().restaurant.dishCount, 25);
  });

  it("serves restaurant menus and global dish search with dietary, allergen, spice, price, and prep filters", async () => {
    const menuRes = await app.inject({
      method: "GET",
      url: "/api/restaurants/R001/menu?vegType=veg&jainFriendly=true&excludeAllergens=peanuts,tree_nuts",
    });
    assert.equal(menuRes.statusCode, 200);
    const menu = menuRes.json();
    assert.equal(menu.restaurant.externalId, "R001");
    for (const d of menu.dishes) {
      assert.equal(d.vegType, "veg");
      assert.equal(d.jainFriendly, true);
      assert.ok(!d.allergens.includes("peanut"));
      assert.ok(!d.allergens.includes("tree_nut"));
      assert.equal(d.available, true);
    }

    // Closed restaurant menu marks dishes unavailable
    const closedMenuRes = await app.inject({
      method: "GET",
      url: "/api/restaurants/R013/menu?limit=5",
    });
    assert.equal(closedMenuRes.statusCode, 200);
    assert.equal(closedMenuRes.json().restaurant.isOpen, false);
    for (const d of closedMenuRes.json().dishes) {
      assert.equal(d.available, false);
    }

    // Global dish filter check
    const dishRes = await app.inject({
      method: "GET",
      url: "/api/dishes?maxPrice=200&maxSpiceLevel=2&maxPrepMinutes=15&excludeAllergens=dairy,gluten&limit=10",
    });
    assert.equal(dishRes.statusCode, 200);
    const dishBody = dishRes.json();
    assert.ok(dishBody.pagination.total > 0);
    for (const d of dishBody.dishes) {
      assert.ok(d.price <= 200);
      assert.ok(d.spiceLevel <= 2);
      assert.ok(d.prepMinutes <= 15);
      assert.ok(!d.allergens.includes("dairy"));
      assert.ok(!d.allergens.includes("gluten"));
    }

    // maxEtaMinutes filter (ETA = prep time + distance-based travel)
    const r001MenuAll = await app.inject({
      method: "GET",
      url: "/api/restaurants/R001/menu?lat=12.9716&lng=77.5946&limit=50",
    });
    assert.equal(r001MenuAll.statusCode, 200);
    const allDishes = r001MenuAll.json().dishes as Array<{ etaMinutes: number; prepMinutes: number }>;
    assert.ok(allDishes.length > 0);
    const minEta = Math.min(...allDishes.map((d) => d.etaMinutes));
    const maxEta = Math.max(...allDishes.map((d) => d.etaMinutes));
    assert.ok(maxEta > minEta, "Expected dishes with varying prep/ETA times");

    const filteredEtaRes = await app.inject({
      method: "GET",
      url: `/api/restaurants/R001/menu?lat=12.9716&lng=77.5946&maxEtaMinutes=${minEta + 5}&limit=50`,
    });
    assert.equal(filteredEtaRes.statusCode, 200);
    const filteredDishes = filteredEtaRes.json().dishes as Array<{ etaMinutes: number; prepMinutes: number }>;
    assert.ok(filteredDishes.length > 0);
    assert.ok(filteredDishes.length < allDishes.length);
    for (const d of filteredDishes) {
      assert.ok(d.etaMinutes <= minEta + 5, `Dish ETA ${d.etaMinutes} exceeded ${minEta + 5}`);
      assert.ok(d.etaMinutes >= d.prepMinutes, "ETA must include travel time on top of prepMinutes");
    }

    // Impossibly tight ETA returns 0 dishes cleanly
    const zeroEtaRes = await app.inject({
      method: "GET",
      url: "/api/restaurants/R001/menu?lat=12.9716&lng=77.5946&maxEtaMinutes=5",
    });
    assert.equal(zeroEtaRes.statusCode, 200);
    assert.equal(zeroEtaRes.json().dishes.length, 0);
    assert.equal(zeroEtaRes.json().pagination.total, 0);
  });

  it("calculates deterministic delivery ETA with zero randomness", async () => {
    const first = await app.inject({
      method: "GET",
      url: "/api/restaurants/R001/eta?lat=12.9716&lng=77.5946&prepMinutes=15",
    });
    const second = await app.inject({
      method: "GET",
      url: "/api/restaurants/R001/eta?lat=12.9716&lng=77.5946&prepMinutes=15",
    });
    assert.equal(first.statusCode, 200);
    assert.deepEqual(first.json().eta, second.json().eta);

    const eta = first.json().eta;
    assert.equal(eta.prepMinutes, 15);
    assert.equal(eta.etaMinutes, eta.prepMinutes + eta.travelMinutes);
    assert.equal(eta.coordinateSource, "request");

    // Verify formula consistency directly
    const r001 = await db.query<{ lat: number; lng: number; city: string }>(
      "SELECT lat, lng, city FROM restaurants WHERE external_id = 'R001'",
    );
    const expected = calculateEta({
      restaurantLat: Number(r001.rows[0]?.lat),
      restaurantLng: Number(r001.rows[0]?.lng),
      restaurantCity: r001.rows[0]?.city ?? "Bengaluru",
      prepMinutes: 15,
      userLat: 12.9716,
      userLng: 77.5946,
    });
    assert.deepEqual(eta, expected);
  });

  it("manages cart lifecycle, computes deterministic totals, and rejects closed or cross-restaurant items", async () => {
    // Reject adding from closed restaurant R013
    const closedAdd = await app.inject({
      method: "POST",
      url: "/api/cart/items",
      headers: { authorization: `Bearer ${userAToken}` },
      payload: { dishId: closedDishExternalId, quantity: 1 },
    });
    assert.equal(closedAdd.statusCode, 409);

    // Add D0001 (from R001, INR 343) x2
    const add1 = await app.inject({
      method: "POST",
      url: "/api/cart/items",
      headers: { authorization: `Bearer ${userAToken}` },
      payload: { dishId: "D0001", quantity: 2, unitPrice: 1 }, // spoofed price must be ignored
    });
    assert.equal(add1.statusCode, 201);
    const cart1 = add1.json().cart;
    assert.equal(cart1.items.length, 1);
    assert.equal(cart1.items[0].unitPrice, 343);
    assert.equal(cart1.charges.subtotal, 686);
    assert.equal(cart1.charges.platformFee, 5);
    assert.equal(cart1.charges.taxAmount, Math.round(686 * 0.05));
    assert.equal(
      cart1.charges.totalAmount,
      cart1.charges.subtotal +
        cart1.charges.deliveryFee +
        cart1.charges.platformFee +
        cart1.charges.taxAmount,
    );

    // Mixing restaurants is rejected
    const mixRes = await app.inject({
      method: "POST",
      url: "/api/cart/items",
      headers: { authorization: `Bearer ${userAToken}` },
      payload: { dishId: otherRestaurantDishId, quantity: 1 },
    });
    assert.equal(mixRes.statusCode, 409);

    // Update quantity to 3
    const patchRes = await app.inject({
      method: "PATCH",
      url: "/api/cart/items/D0001",
      headers: { authorization: `Bearer ${userAToken}` },
      payload: { quantity: 3 },
    });
    assert.equal(patchRes.statusCode, 200);
    assert.equal(patchRes.json().cart.charges.subtotal, 343 * 3);

    // User B's cart is completely independent and empty
    const cartB = await app.inject({
      method: "GET",
      url: "/api/cart",
      headers: { authorization: `Bearer ${userBToken}` },
    });
    assert.equal(cartB.statusCode, 200);
    assert.equal(cartB.json().cart.items.length, 0);
    assert.equal(cartB.json().cart.charges.totalAmount, 0);

    // User B cannot delete User A's item
    const crossDelete = await app.inject({
      method: "DELETE",
      url: `/api/cart/items/${cart1.items[0].id}`,
      headers: { authorization: `Bearer ${userBToken}` },
    });
    assert.equal(crossDelete.statusCode, 404);
  });

  it("re-checks restaurant availability during order placement inside transaction", async () => {
    // Direct order placement without confirmationId is always rejected
    const unconfirmed = await app.inject({
      method: "POST",
      url: "/api/orders",
      headers: { authorization: `Bearer ${userAToken}` },
      payload: { lat: 12.9716, lng: 77.5946 },
    });
    assert.equal(unconfirmed.statusCode, 409);
    assert.equal(unconfirmed.json().error, "CONFIRMATION_REQUIRED");

    // Temporarily close R001 after User A already has D0001 in cart
    await db.query("UPDATE restaurants SET is_open = FALSE WHERE external_id = 'R001'");
    try {
      const blockedPreview = await app.inject({
        method: "POST",
        url: "/api/orders/preview",
        headers: { authorization: `Bearer ${userAToken}` },
        payload: { lat: 12.9716, lng: 77.5946 },
      });
      assert.equal(blockedPreview.statusCode, 409);
      assert.equal(blockedPreview.json().error, "RESTAURANT_CLOSED");
    } finally {
      await db.query("UPDATE restaurants SET is_open = TRUE WHERE external_id = 'R001'");
    }
  });

  it("advances order through full lifecycle and enforces valid transitions & ownership", async () => {
    const previewRes = await app.inject({
      method: "POST",
      url: "/api/orders/preview",
      headers: { authorization: `Bearer ${userAToken}` },
      payload: { lat: 12.9716, lng: 77.5946 },
    });
    assert.equal(previewRes.statusCode, 201);
    const confirmationId = previewRes.json().preview.confirmationId;

    const placeRes = await app.inject({
      method: "POST",
      url: "/api/orders",
      headers: { authorization: `Bearer ${userAToken}` },
      payload: { confirmationId },
    });
    assert.equal(placeRes.statusCode, 201);
    const order = placeRes.json().order;
    assert.equal(order.status, "PLACED");
    assert.equal(order.charges.subtotal, 1029);
    assert.ok(order.etaMinutes > 0);
    assert.equal(order.events.length, 1);

    // Cart should now be empty after checkout
    const postCart = await app.inject({
      method: "GET",
      url: "/api/cart",
      headers: { authorization: `Bearer ${userAToken}` },
    });
    assert.equal(postCart.json().cart.items.length, 0);

    // Invalid jump PLACED -> DELIVERED must fail
    const badJump = await app.inject({
      method: "POST",
      url: `/api/orders/${order.id}/advance`,
      headers: { authorization: `Bearer ${userAToken}` },
      payload: { targetStatus: "DELIVERED" },
    });
    assert.equal(badJump.statusCode, 409);

    // User B cannot view, advance, or cancel User A's order
    const bView = await app.inject({
      method: "GET",
      url: `/api/orders/${order.id}`,
      headers: { authorization: `Bearer ${userBToken}` },
    });
    assert.equal(bView.statusCode, 403);

    const bAdvance = await app.inject({
      method: "POST",
      url: `/api/orders/${order.id}/advance`,
      headers: { authorization: `Bearer ${userBToken}` },
      payload: {},
    });
    assert.equal(bAdvance.statusCode, 403);

    const bCancel = await app.inject({
      method: "POST",
      url: `/api/orders/${order.id}/cancel`,
      headers: { authorization: `Bearer ${userBToken}` },
      payload: {},
    });
    assert.equal(bCancel.statusCode, 403);

    // Advance sequentially: PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
    const step1 = await app.inject({
      method: "POST",
      url: `/api/orders/${order.id}/advance`,
      headers: { authorization: `Bearer ${userAToken}` },
      payload: {},
    });
    assert.equal(step1.json().order.status, "ACCEPTED");

    const step2 = await app.inject({
      method: "POST",
      url: `/api/orders/${order.id}/advance`,
      headers: { authorization: `Bearer ${userAToken}` },
      payload: {},
    });
    assert.equal(step2.json().order.status, "PREPARING");

    // Cancellation disallowed once PREPARING
    const lateCancel = await app.inject({
      method: "POST",
      url: `/api/orders/${order.id}/cancel`,
      headers: { authorization: `Bearer ${userAToken}` },
      payload: { reason: "Changed mind" },
    });
    assert.equal(lateCancel.statusCode, 409);

    const step3 = await app.inject({
      method: "POST",
      url: `/api/orders/${order.id}/advance`,
      headers: { authorization: `Bearer ${userAToken}` },
      payload: {},
    });
    assert.equal(step3.json().order.status, "OUT_FOR_DELIVERY");

    const step4 = await app.inject({
      method: "POST",
      url: `/api/orders/${order.id}/advance`,
      headers: { authorization: `Bearer ${userAToken}` },
      payload: {},
    });
    assert.equal(step4.json().order.status, "DELIVERED");
    assert.equal(step4.json().order.events.length, 5);

    // Terminal DELIVERED cannot advance further
    const beyondTerminal = await app.inject({
      method: "POST",
      url: `/api/orders/${order.id}/advance`,
      headers: { authorization: `Bearer ${userAToken}` },
      payload: {},
    });
    assert.equal(beyondTerminal.statusCode, 409);
  });

  it("allows cancelling an order in PLACED or ACCEPTED state", async () => {
    await app.inject({
      method: "POST",
      url: "/api/cart/items",
      headers: { authorization: `Bearer ${userBToken}` },
      payload: { dishId: otherRestaurantDishId, quantity: 1 },
    });
    const previewRes = await app.inject({
      method: "POST",
      url: "/api/orders/preview",
      headers: { authorization: `Bearer ${userBToken}` },
      payload: {},
    });
    assert.equal(previewRes.statusCode, 201);
    const confirmationId = previewRes.json().preview.confirmationId;

    const orderRes = await app.inject({
      method: "POST",
      url: "/api/orders/confirm",
      headers: { authorization: `Bearer ${userBToken}` },
      payload: { confirmationId },
    });
    assert.equal(orderRes.statusCode, 201);
    const orderId = orderRes.json().order.id;

    // Move to ACCEPTED then cancel
    const acc = await app.inject({
      method: "POST",
      url: `/api/orders/${orderId}/advance`,
      headers: { authorization: `Bearer ${userBToken}` },
      payload: {},
    });
    assert.equal(acc.json().order.status, "ACCEPTED");

    const cancel = await app.inject({
      method: "POST",
      url: `/api/orders/${orderId}/cancel`,
      headers: { authorization: `Bearer ${userBToken}` },
      payload: { reason: "Ordered by mistake" },
    });
    assert.equal(cancel.statusCode, 200);
    assert.equal(cancel.json().order.status, "CANCELLED");
    assert.equal(cancel.json().order.cancellationReason, "Ordered by mistake");
  });

  it("verifies pickup QR scan-dispatch code, transitions cleanly to OUT_FOR_DELIVERY, and blocks replay/cross-user", async () => {
    await app.inject({
      method: "POST",
      url: "/api/cart/items",
      headers: { authorization: `Bearer ${userBToken}` },
      payload: { dishId: otherRestaurantDishId, quantity: 1 },
    });
    const previewRes = await app.inject({
      method: "POST",
      url: "/api/orders/preview",
      headers: { authorization: `Bearer ${userBToken}` },
      payload: {},
    });
    const confirmationId = previewRes.json().preview.confirmationId;
    const orderRes = await app.inject({
      method: "POST",
      url: "/api/orders/confirm",
      headers: { authorization: `Bearer ${userBToken}` },
      payload: { confirmationId },
    });
    const orderId = String(orderRes.json().order.id);
    const expectedCode = `TWG-${orderId.replace(/[^a-f0-9]/gi, "").toUpperCase().slice(-6).padStart(6, "0")}`;

    // Wrong code rejected with 400
    const badCode = await app.inject({
      method: "POST",
      url: `/api/orders/${orderId}/scan-dispatch`,
      headers: { authorization: `Bearer ${userBToken}` },
      payload: { pickupCode: "TWG-000000" },
    });
    assert.equal(badCode.statusCode, 400);
    assert.equal(badCode.json().error, "INVALID_PICKUP_CODE");

    // Cross-user rejected with 403
    const crossUser = await app.inject({
      method: "POST",
      url: `/api/orders/${orderId}/scan-dispatch`,
      headers: { authorization: `Bearer ${userAToken}` },
      payload: { pickupCode: expectedCode },
    });
    assert.equal(crossUser.statusCode, 403);

    // Valid code transitions PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY with real event log
    const scanOk = await app.inject({
      method: "POST",
      url: `/api/orders/${orderId}/scan-dispatch`,
      headers: { authorization: `Bearer ${userBToken}` },
      payload: { pickupCode: expectedCode },
    });
    assert.equal(scanOk.statusCode, 200);
    assert.equal(scanOk.json().order.status, "OUT_FOR_DELIVERY");
    assert.ok(scanOk.json().order.events.length >= 4);
    assert.ok(
      scanOk.json().order.events.some((e: { toStatus: string; note: string }) =>
        e.toStatus === "OUT_FOR_DELIVERY" && e.note.includes("QR"),
      ),
    );

    // Duplicate scan rejected with 409
    const duplicate = await app.inject({
      method: "POST",
      url: `/api/orders/${orderId}/scan-dispatch`,
      headers: { authorization: `Bearer ${userBToken}` },
      payload: { pickupCode: expectedCode },
    });
    assert.equal(duplicate.statusCode, 409);
  });

  it("enforces strict user-city ordering and blocks cross-city cart, preview, and placement", async () => {
    // Provision a fresh Mumbai user
    const mumRes = await app.inject({
      method: "POST",
      url: "/api/eval/token",
      payload: { diet: "nonveg", allergens: [], city: "Mumbai", budget: 2000 },
    });
    assert.equal(mumRes.statusCode, 201);
    const mumToken = mumRes.json().token as string;

    // Look up a Bengaluru dish (R001) and a Mumbai dish (R002)
    const blrDishRes = await db.query<{ external_id: string }>(
      `
      SELECT d.external_id FROM dishes d
      INNER JOIN restaurants r ON r.id = d.restaurant_id
      WHERE r.external_id = 'R001'
      ORDER BY d.price ASC LIMIT 1
      `,
    );
    const blrDishId = blrDishRes.rows[0]?.external_id ?? "";
    const mumDishId = otherRestaurantDishId; // R002 (Mumbai)

    // 1. Mumbai user trying to add a Bengaluru dish must be blocked with 422 CITY_MISMATCH
    const crossAdd = await app.inject({
      method: "POST",
      url: "/api/cart/items",
      headers: { authorization: `Bearer ${mumToken}` },
      payload: { dishId: blrDishId, quantity: 1 },
    });
    assert.equal(crossAdd.statusCode, 422);
    assert.equal(crossAdd.json().error, "CITY_MISMATCH");

    // Verify durable audit log recorded the block
    const auditRes = await db.query<{ action: string }>(
      `SELECT action FROM audit_logs WHERE action = 'security.city_mismatch_blocked' LIMIT 1`,
    );
    assert.equal(auditRes.rows.length, 1);

    // 2. Mumbai user can order normally from a Mumbai restaurant (R002)
    const okAdd = await app.inject({
      method: "POST",
      url: "/api/cart/items",
      headers: { authorization: `Bearer ${mumToken}` },
      payload: { dishId: mumDishId, quantity: 1 },
    });
    assert.equal(okAdd.statusCode, 201);

    const previewOk = await app.inject({
      method: "POST",
      url: "/api/orders/preview",
      headers: { authorization: `Bearer ${mumToken}` },
      payload: {},
    });
    assert.equal(previewOk.statusCode, 201);
    const confirmationId = previewOk.json().preview.confirmationId as string;

    // 3. Changing user city to Bengaluru after preview must block confirmation with 422 CITY_MISMATCH
    const patchBlr = await app.inject({
      method: "PATCH",
      url: "/api/profile",
      headers: { authorization: `Bearer ${mumToken}` },
      payload: { city: "Bengaluru" },
    });
    assert.equal(patchBlr.statusCode, 200);

    const blockedConfirm = await app.inject({
      method: "POST",
      url: "/api/orders/confirm",
      headers: { authorization: `Bearer ${mumToken}` },
      payload: { confirmationId },
    });
    assert.equal(blockedConfirm.statusCode, 422);
    assert.equal(blockedConfirm.json().error, "CITY_MISMATCH");

    // 4. Re-preview while holding a Mumbai cart as a Bengaluru user is also blocked
    const blockedPreview = await app.inject({
      method: "POST",
      url: "/api/orders/preview",
      headers: { authorization: `Bearer ${mumToken}` },
      payload: {},
    });
    assert.equal(blockedPreview.statusCode, 422);
    assert.equal(blockedPreview.json().error, "CITY_MISMATCH");

    // 5. After switching back to Mumbai, placing the Mumbai order succeeds,
    // and ordering from Bengaluru afterward is still blocked
    await app.inject({
      method: "PATCH",
      url: "/api/profile",
      headers: { authorization: `Bearer ${mumToken}` },
      payload: { city: "Mumbai" },
    });
    const orderOk = await app.inject({
      method: "POST",
      url: "/api/orders",
      headers: { authorization: `Bearer ${mumToken}` },
      payload: { confirmationId },
    });
    assert.equal(orderOk.statusCode, 201);
    assert.equal(orderOk.json().order.restaurant.city, "Mumbai");

    const secondOrderBlr = await app.inject({
      method: "POST",
      url: "/api/cart/items",
      headers: { authorization: `Bearer ${mumToken}` },
      payload: { dishId: blrDishId, quantity: 1 },
    });
    assert.equal(secondOrderBlr.statusCode, 422);
    assert.equal(secondOrderBlr.json().error, "CITY_MISMATCH");
  });
});
