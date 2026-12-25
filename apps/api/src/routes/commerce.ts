import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { DatabaseClient } from "@twiggy/database";
import {
  AddCartItemRequestSchema,
  AdvanceOrderRequestSchema,
  CancelOrderRequestSchema,
  ConfirmOrderRequestSchema,
  EtaQuerySchema,
  MenuQuerySchema,
  OrdersQuerySchema,
  PlaceOrderRequestSchema,
  PreviewOrderRequestSchema,
  RestaurantQuerySchema,
  UpdateCartItemRequestSchema,
} from "@twiggy/shared";
import type { AppConfig } from "../config.js";
import { createAuthMiddleware } from "../auth/middleware.js";
import { HttpError } from "../commerce/errors.js";
import { calculateEta } from "../commerce/eta.js";
import {
  addCartItem,
  advanceOwnedOrder,
  cancelOwnedOrder,
  clearActiveCart,
  confirmOrderFromPreview,
  findRestaurantRow,
  getDishDetail,
  getOrCreateCartView,
  getOwnedOrder,
  getRestaurantDetail,
  getRestaurantMenu,
  listOwnedOrders,
  listRestaurants,
  previewOrderFromCart,
  queryDishes,
  removeCartItem,
  scanDispatchOwnedOrder,
  updateCartItemQuantity,
} from "../commerce/repository.js";
import { recordSecurityEvent } from "../commerce/trustshield.js";

const ID_PARAM_SCHEMA = z.object({ id: z.string().trim().min(1).max(64) });
const ITEM_ID_PARAM_SCHEMA = z.object({ itemId: z.string().trim().min(1).max(64) });
const UUID_ID_PARAM_SCHEMA = z.object({ id: z.string().uuid("Valid order UUID is required.") });

function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`)
    .join("; ");
}

function parseOrThrow<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new HttpError(400, "VALIDATION_ERROR", formatZodError(parsed.error));
  }
  return parsed.data;
}

function requireUserId(request: FastifyRequest, reply: FastifyReply): string | null {
  const userId = request.auth?.userId;
  if (!userId) {
    void reply.code(401).send({ error: "Unauthorized", message: "Authentication required." });
    return null;
  }
  return userId;
}

export async function registerCommerceRoutes(
  app: FastifyInstance,
  db: DatabaseClient,
  config: AppConfig,
): Promise<void> {
  const requireAuth = createAuthMiddleware(db, config);

  /* -------------------------- Restaurants -------------------------- */
  app.get("/api/restaurants", async (request) => {
    const query = parseOrThrow(RestaurantQuerySchema, request.query);
    return listRestaurants(db, query);
  });

  app.get("/api/restaurants/:id", async (request) => {
    const params = parseOrThrow(ID_PARAM_SCHEMA, request.params);
    const restaurant = await getRestaurantDetail(db, params.id);
    return { restaurant };
  });

  app.get("/api/restaurants/:id/menu", async (request) => {
    const params = parseOrThrow(ID_PARAM_SCHEMA, request.params);
    const query = parseOrThrow(MenuQuerySchema, request.query);
    return getRestaurantMenu(db, params.id, query);
  });

  app.get("/api/restaurants/:id/eta", async (request) => {
    const params = parseOrThrow(ID_PARAM_SCHEMA, request.params);
    const query = parseOrThrow(EtaQuerySchema, request.query);
    const restaurant = await findRestaurantRow(db, params.id);
    if (!restaurant) {
      throw new HttpError(404, "RESTAURANT_NOT_FOUND", `Restaurant "${params.id}" was not found.`);
    }

    let prepMinutes = query.prepMinutes;
    if (prepMinutes === undefined) {
      const avgPrepRes = await db.query<{ avg_prep: string | null }>(
        `SELECT CEIL(AVG(prep_minutes))::text AS avg_prep FROM dishes WHERE restaurant_id = $1`,
        [restaurant.id],
      );
      prepMinutes = Math.max(1, Number(avgPrepRes.rows[0]?.avg_prep ?? 15));
    }

    const eta = calculateEta({
      restaurantLat: Number(restaurant.lat),
      restaurantLng: Number(restaurant.lng),
      restaurantCity: restaurant.city,
      prepMinutes,
      userLat: query.lat,
      userLng: query.lng,
      coordinateSource:
        query.lat !== undefined && query.lng !== undefined ? "request" : undefined,
    });

    return {
      restaurant: {
        id: restaurant.id,
        externalId: restaurant.external_id,
        name: restaurant.name,
        city: restaurant.city,
        isOpen: restaurant.is_open,
      },
      eta,
    };
  });

  /* ---------------------------- Dishes ----------------------------- */
  app.get("/api/dishes", async (request) => {
    const query = parseOrThrow(MenuQuerySchema, request.query);
    return queryDishes(db, query);
  });

  app.get("/api/dishes/:id", async (request) => {
    const params = parseOrThrow(ID_PARAM_SCHEMA, request.params);
    return getDishDetail(db, params.id);
  });

  /* ----------------------------- Cart ------------------------------ */
  app.post("/api/cart", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const cart = await getOrCreateCartView(db, userId);
    return reply.code(200).send({ cart });
  });

  app.get("/api/cart", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const cart = await getOrCreateCartView(db, userId);
    return reply.code(200).send({ cart });
  });

  app.post("/api/cart/items", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const body = parseOrThrow(AddCartItemRequestSchema, request.body);
    const cart = await addCartItem(db, userId, body.dishId, body.quantity);
    return reply.code(201).send({ cart });
  });

  app.patch("/api/cart/items/:itemId", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const params = parseOrThrow(ITEM_ID_PARAM_SCHEMA, request.params);
    const body = parseOrThrow(UpdateCartItemRequestSchema, request.body);
    const cart = await updateCartItemQuantity(db, userId, params.itemId, body.quantity);
    return reply.code(200).send({ cart });
  });

  app.delete("/api/cart/items/:itemId", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const params = parseOrThrow(ITEM_ID_PARAM_SCHEMA, request.params);
    const cart = await removeCartItem(db, userId, params.itemId);
    return reply.code(200).send({ cart });
  });

  app.delete("/api/cart", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const cart = await clearActiveCart(db, userId);
    return reply.code(200).send({ cart });
  });

  /* ---------------------------- Orders ----------------------------- */
  app.post("/api/orders/preview", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const body = parseOrThrow(PreviewOrderRequestSchema, request.body ?? {});
    const preview = await previewOrderFromCart(db, userId, body, { ipAddress: request.ip });
    return reply.code(201).send({ preview });
  });

  app.post("/api/orders/confirm", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const body = parseOrThrow(ConfirmOrderRequestSchema, request.body);
    const order = await confirmOrderFromPreview(db, userId, body.confirmationId, request.ip, {
      highValueConfirmed: body.highValueConfirmed,
    });
    return reply.code(201).send({ order });
  });

  app.post("/api/orders", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const body = parseOrThrow(PlaceOrderRequestSchema, request.body ?? {});
    if (!body.confirmationId) {
      await recordSecurityEvent(db, {
        userId,
        action: "security.confirmation_bypass_blocked",
        resourceType: "order",
        metadata: { route: "POST /api/orders", reason: "missing_confirmation_id" },
        ipAddress: request.ip,
      });
      throw new HttpError(
        409,
        "CONFIRMATION_REQUIRED",
        "Orders cannot be placed without a valid, unexpired confirmationId from POST /api/orders/preview.",
      );
    }
    const order = await confirmOrderFromPreview(db, userId, body.confirmationId, request.ip, {
      highValueConfirmed: body.highValueConfirmed,
    });
    return reply.code(201).send({ order });
  });

  app.get("/api/orders", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const query = parseOrThrow(OrdersQuerySchema, request.query);
    return listOwnedOrders(db, userId, query);
  });

  app.get("/api/orders/:id", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const params = parseOrThrow(UUID_ID_PARAM_SCHEMA, request.params);
    const order = await getOwnedOrder(db, userId, params.id);
    return reply.code(200).send({ order });
  });

  /** Real-time SSE order lifecycle stream (strict Bearer auth + ownership enforced). */
  app.get("/api/orders/:id/stream", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const params = parseOrThrow(UUID_ID_PARAM_SCHEMA, request.params);

    // Verify ownership BEFORE hijacking response stream.
    let lastOrder = await getOwnedOrder(db, userId, params.id);
    let lastKey = `${lastOrder.status}:${lastOrder.events.length}`;

    // Because reply.hijack() bypasses @fastify/cors hooks, attach verified CORS headers manually.
    const origin = request.headers.origin;
    const corsHeaders: Record<string, string> = {};
    if (origin && config.corsOrigins.includes(origin)) {
      corsHeaders["Access-Control-Allow-Origin"] = origin;
      corsHeaders["Access-Control-Allow-Credentials"] = "true";
      corsHeaders["Vary"] = "Origin";
    }

    reply.hijack();
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
      ...corsHeaders,
    });
    reply.raw.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      if (!reply.raw.writableEnded) {
        reply.raw.write(`event: ${event}\n`);
        reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
      }
    };

    sendEvent("order", { order: lastOrder });

    const isTerminal = (status: string) => status === "DELIVERED" || status === "CANCELLED";
    if (isTerminal(lastOrder.status)) {
      reply.raw.end();
      return;
    }

    let closed = false;
    const timer = setInterval(async () => {
      if (closed) return;
      try {
        const latest = await getOwnedOrder(db, userId, params.id);
        const key = `${latest.status}:${latest.events.length}`;
        if (key !== lastKey) {
          lastOrder = latest;
          lastKey = key;
          sendEvent("order", { order: latest });
        } else {
          sendEvent("heartbeat", { ts: Date.now() });
        }
        if (isTerminal(latest.status)) {
          closed = true;
          clearInterval(timer);
          reply.raw.end();
        }
      } catch {
        closed = true;
        clearInterval(timer);
        reply.raw.end();
      }
    }, 1000);

    request.raw.on("close", () => {
      closed = true;
      clearInterval(timer);
    });
  });

  app.post("/api/orders/:id/advance", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const params = parseOrThrow(UUID_ID_PARAM_SCHEMA, request.params);
    const body = parseOrThrow(AdvanceOrderRequestSchema, request.body ?? {});
    const order = await advanceOwnedOrder(
      db,
      userId,
      params.id,
      body.targetStatus,
      body.note,
      request.ip,
    );
    return reply.code(200).send({ order });
  });

  app.post("/api/orders/:id/scan-dispatch", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const params = parseOrThrow(UUID_ID_PARAM_SCHEMA, request.params);
    const body = parseOrThrow(
      z.object({
        pickupCode: z.string().trim().min(4).max(32),
        note: z.string().trim().max(240).optional(),
      }),
      request.body,
    );
    const order = await scanDispatchOwnedOrder(
      db,
      userId,
      params.id,
      body.pickupCode,
      body.note,
      request.ip,
    );
    return reply.code(200).send({ order });
  });

  app.post("/api/orders/:id/cancel", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const params = parseOrThrow(UUID_ID_PARAM_SCHEMA, request.params);
    const body = parseOrThrow(CancelOrderRequestSchema, request.body ?? {});
    const order = await cancelOwnedOrder(db, userId, params.id, body.reason, request.ip);
    return reply.code(200).send({ order });
  });
}
